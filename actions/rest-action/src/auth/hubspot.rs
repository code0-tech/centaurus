//! HubSpot signs the bytes on the wire. JSON objects lose their key order
//! when the REST adapter builds a Tucana Struct, so authenticate before parsing.
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{Engine, engine::general_purpose::STANDARD};
use hyper::{HeaderMap, Method, Uri};
use ring::{digest, hmac};
use subtle::ConstantTimeEq;
use tucana::{aquila::ActionFlow, shared::value::Kind};

use crate::flow_setting;

pub(crate) struct HubSpotAuth<'a> {
    secret: &'a str,
    url: &'a str,
}

impl<'a> HubSpotAuth<'a> {
    pub(super) fn from_flow(flow: &'a ActionFlow) -> Option<Self> {
        let auth = flow_setting::as_struct(flow, "http_auth_value")?;
        let text = |key| match auth.fields.get(key)?.kind.as_ref()? {
            Kind::StringValue(value) if !value.trim().is_empty() => Some(value.trim()),
            _ => None,
        };
        Some(Self {
            secret: text("clientSecret")?,
            url: text("requestUrl")?,
        })
    }

    pub(crate) fn verify(
        &self,
        method: &Method,
        uri: &Uri,
        headers: &HeaderMap,
        body: &[u8],
    ) -> bool {
        let Ok(now) = SystemTime::now().duration_since(UNIX_EPOCH) else {
            return false;
        };
        let Ok(public_url) = self.url.parse::<Uri>() else {
            return false;
        };
        // Use the configured external origin, never an untrusted Host header.
        method == Method::POST
            && matches!(public_url.scheme_str(), Some("https" | "http"))
            && public_url.authority().is_some()
            && public_url.path_and_query() == uri.path_and_query()
            && self.verify_at(headers, body, now.as_millis())
    }

    fn verify_at(&self, headers: &HeaderMap, body: &[u8], now_ms: u128) -> bool {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
        if headers.contains_key("x-hubspot-signature-v3") {
            let Some(ts) = header("x-hubspot-request-timestamp") else {
                return false;
            };
            let Ok(timestamp) = ts.parse::<u128>() else {
                return false;
            };
            if now_ms.abs_diff(timestamp) > 300_000 {
                return false;
            }
            let key = hmac::Key::new(hmac::HMAC_SHA256, self.secret.as_bytes());
            let mut ctx = hmac::Context::with_key(&key);
            ctx.update(b"POST");
            ctx.update(&decode_uri(self.url));
            ctx.update(body);
            ctx.update(ts.as_bytes());
            let signature = header("x-hubspot-signature-v3").unwrap_or_default();
            let expected = STANDARD.encode(ctx.sign().as_ref());
            return expected.as_bytes().ct_eq(signature.as_bytes()).into();
        }
        let Some(signature) = header("x-hubspot-signature") else {
            return false;
        };
        let mut ctx = digest::Context::new(&digest::SHA256);
        ctx.update(self.secret.as_bytes());
        match header("x-hubspot-signature-version") {
            Some("v1") | None => (),
            Some("v2") => {
                ctx.update(b"POST");
                ctx.update(self.url.as_bytes());
            }
            _ => return false,
        }
        ctx.update(body);
        let mut actual = [0u8; 32];
        if signature.len() != 64 || !signature.bytes().all(|b| b.is_ascii_hexdigit()) {
            return false;
        }
        for (i, byte) in actual.iter_mut().enumerate() {
            let Ok(b) = u8::from_str_radix(&signature[i * 2..i * 2 + 2], 16) else {
                return false;
            };
            *byte = b;
        }
        ctx.finish().as_ref().ct_eq(&actual).into()
    }
}

// Decode only the characters listed in HubSpot's v3 validation rules.
// In particular, a space encoded as %20 stays encoded.
fn decode_uri(url: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(url.len());
    let mut it = url.as_bytes().iter();
    while let Some(&c) = it.next() {
        if c == b'%'
            && let Some(encoded) = it.as_slice().get(..2)
            && let Ok(pair) = std::str::from_utf8(encoded)
            && let Ok(b) = u8::from_str_radix(pair, 16)
            && b":/?@!$'()*,;".contains(&b)
        {
            out.push(b);
            it.nth(1);
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use hyper::header::HeaderValue;

    const AUTH: HubSpotAuth<'static> = HubSpotAuth {
        secret: "secret",
        url: "https://hooks.example.org/lead?a=%2F%20",
    };
    const BODY: &[u8] = br#"[{"z": 1, "a":2}]"#;
    const NOW: u128 = 1_800_000_000_000;

    #[test]
    fn legacy_signatures_require_the_original_bytes_and_expected_route() {
        let uri = "/lead?a=%2F%20".parse().unwrap();
        let mut headers = HeaderMap::new();
        assert!(!AUTH.verify(&Method::POST, &uri, &headers, BODY));
        for (version, hash) in [
            (
                "v1",
                "2cafbc1320cdaf06d52d9b4ddd9bd15a3bf677f4a3d1ddd08b8c7bc9669548e0",
            ),
            (
                "v2",
                "5fb6079bf0e929aa4dcfeac34bb3474a0a6a2c9bdcba769ee36299f2dbe57f83",
            ),
        ] {
            headers.insert(
                "x-hubspot-signature-version",
                HeaderValue::from_static(version),
            );
            headers.insert("x-hubspot-signature", HeaderValue::from_static(hash));
            assert!(AUTH.verify(&Method::POST, &uri, &headers, BODY));
            assert!(!AUTH.verify(&Method::POST, &uri, &headers, br#"[{"a":2,"z":1}]"#));
            assert!(!AUTH.verify(&Method::POST, &"/other".parse().unwrap(), &headers, BODY));
            assert!(!AUTH.verify(&Method::GET, &uri, &headers, BODY));
        }
    }

    #[test]
    fn v3_uses_the_decoded_uri_and_never_falls_back_to_a_valid_v1() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-hubspot-signature",
            HeaderValue::from_static(
                "2cafbc1320cdaf06d52d9b4ddd9bd15a3bf677f4a3d1ddd08b8c7bc9669548e0",
            ),
        );
        headers.insert(
            "x-hubspot-signature-v3",
            HeaderValue::from_static("U3Z3tZLnxayHzMJ3MvPhjNRMKGnnoQ6Et5bMrQ5Bu6E="),
        );
        assert!(!AUTH.verify_at(&headers, BODY, NOW));
        headers.insert(
            "x-hubspot-request-timestamp",
            HeaderValue::from_static("1800000000000"),
        );
        assert!(AUTH.verify_at(&headers, BODY, NOW + 300_000));
        assert!(!AUTH.verify_at(&headers, BODY, NOW + 300_001));
        assert!(!AUTH.verify_at(&headers, BODY, NOW - 300_001));
        assert!(!AUTH.verify_at(&headers, b"[]", NOW));
        headers.insert("x-hubspot-signature-v3", HeaderValue::from_static(""));
        assert!(!AUTH.verify_at(&headers, BODY, NOW));
    }

    #[test]
    fn missing_hubspot_credentials_fail_closed() {
        use tucana::shared::{FlowSetting, helper::value::ToValue};
        let mut flow = ActionFlow::default();
        assert!(
            crate::auth::validate_flow_auth(&flow, &HeaderMap::new())
                .unwrap()
                .is_none()
        );
        flow.settings.push(FlowSetting {
            flow_setting_id: "http_auth".into(),
            value: Some("HubSpot".to_string().to_value()),
            ..Default::default()
        });
        assert!(crate::auth::validate_flow_auth(&flow, &HeaderMap::new()).is_err());
    }
}

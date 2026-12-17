// Temporary bridge until the FILE-aware Hercules and Tucana packages are published.
// Each action builds from its own Docker context, so it needs both local tarballs.
import {execFileSync} from "node:child_process";
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const sdk = resolve(process.argv[2] ?? join(root, "../hercules/ts"));
const tucana = join(sdk, "node_modules/@code0-tech/tucana");
const manifest = dir => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
if (manifest(sdk).name !== "@code0-tech/hercules" || manifest(tucana).version !== manifest(sdk).peerDependencies["@code0-tech/tucana"]) {
    throw new Error("Pass the built Hercules ts directory with its matching Tucana dependency installed.");
}
if (!readFileSync(join(sdk, "dist/definitions/taurus-file/data_types/file.d.ts"), "utf8").includes("checksum:")) {
    throw new Error("Build Hercules with the stored FILE definitions first.");
}
const temp = mkdtempSync(join(tmpdir(), "centaurus-sdk-"));
try {
    for (const [dir, name] of [[sdk, "hercules"], [tucana, "tucana"]]) {
        const [pack] = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temp], {cwd: dir, encoding: "utf8"}));
        for (const action of ["s3", "slack", "smtp"]) {
            const dest = join(root, "actions", action + "-action", "vendor");
            mkdirSync(dest, {recursive: true});
            copyFileSync(join(temp, pack.filename), join(dest, name + ".tgz"));
        }
    }
} finally {
    rmSync(temp, {recursive: true, force: true});
}
console.log("Prepared file SDKs. Run npm install in s3-action, slack-action and smtp-action to refresh changed lockfiles.");

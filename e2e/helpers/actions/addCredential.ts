import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { exec, generateRandomName } from "../../utils";
import type { Action } from "../action";
import type { User } from "../auth";
import type { JujuCLI } from "../juju-cli";
import { CloudCredential } from "../objects";

/**
 * Add a new credential to the controller for the provided owner.
 *
 * The credential is a copy of the client credential that the provider already
 * has (stored in ~/.local/share/juju/credentials.yaml), uploaded under a new
 * name so that it doesn't collide with any existing credentials.
 */
export class AddCredential implements Action<CloudCredential> {
  public credential: CloudCredential;

  constructor(
    jujuCLI: JujuCLI,
    owner: User,
    name = generateRandomName("credential"),
  ) {
    this.credential = new CloudCredential(name, jujuCLI.provider, owner);
  }

  async run(jujuCLI: JujuCLI): Promise<void> {
    const { cloud, name, owner } = this.credential;
    // Credentials belong to the user that uploads them.
    await owner.cliLogin(jujuCLI.browser);
    const dir = await mkdtemp(path.join(tmpdir(), "juju-credential-"));
    try {
      const file = path.join(dir, "credentials.yaml");
      const { stdout } = await exec(
        `juju credentials --client --format yaml --show-secrets | CLOUD='${cloud}' NAME='${name}' yq '{"credentials": {env(CLOUD): {env(NAME): .client-credentials[env(CLOUD)][env(CLOUD)]}}}'`,
      );
      await writeFile(file, stdout, { mode: 0o600 });
      await exec(
        `juju add-credential '${cloud}' -c '${jujuCLI.controller}' -f '${file}'`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async rollback(jujuCLI: JujuCLI): Promise<void> {
    const { cloud, name, owner } = this.credential;
    // Credentials can only be removed by their owner.
    await owner.cliLogin(jujuCLI.browser);
    await exec(
      `juju remove-credential -c '${jujuCLI.controller}' '${cloud}' '${name}'`,
    );
  }

  result(): CloudCredential {
    return this.credential;
  }

  debug(): string {
    return `Add credential '${this.credential.name}' (owner: ${this.credential.owner.cliUsername})`;
  }
}

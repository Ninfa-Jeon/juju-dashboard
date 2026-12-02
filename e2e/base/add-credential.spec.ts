import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

import { Label as CredentialsLabel } from "pages/CredentialsIndex/types";
import { AddCredentialPanelLabel } from "panels/AddCredentialPanel";
import { AUTH_TYPE_SCHEMAS } from "panels/AddCredentialPanel/Fields/authTypeSchemas";
import urls from "urls";

import { Provider, test } from "../fixtures/setup";
import { ActionStack } from "../helpers/action";
import { AddCredential } from "../helpers/actions";
import type { User } from "../helpers/auth";
import type { JujuCLI } from "../helpers/juju-cli";
import { CloudCredential } from "../helpers/objects";
import { generateRandomName, juju } from "../utils";

// The cloud types, as used by the auth type schemas, for the providers the tests run against.
const CLOUD_TYPES: Record<Provider, string> = {
  [Provider.LOCALHOST]: "lxd",
  [Provider.MICROK8S]: "kubernetes",
};

/**
 * Fill in the add credential form, using the client credential for the provider as the contents of
 * the new credential.
 */
const fillAddCredentialForm = async (
  page: Page,
  jujuCLI: JujuCLI,
  name: string,
): Promise<void> => {
  const { "auth-type": authType, ...attrs } = await juju.getClientCredential(
    jujuCLI.provider,
  );
  const fields =
    AUTH_TYPE_SCHEMAS[CLOUD_TYPES[jujuCLI.provider as Provider]].authTypes[
      authType
    ];
  await page.locator('input[name="name"]').fill(name);
  await page
    .locator('select[name="cloud"]')
    .selectOption({ label: jujuCLI.provider });
  await page.locator('select[name="authType"]').selectOption(authType);
  for (const { name: fieldName } of fields) {
    if (attrs[fieldName]) {
      await page
        .locator(`[name="authAttrs.${fieldName}"]`)
        .fill(attrs[fieldName]);
    }
  }
};

test.describe("Add credential", () => {
  let actions: ActionStack;
  let owner: User;
  // The credential added by the test (if any) that needs to be removed afterwards.
  let addedCredential: CloudCredential | null;

  test.beforeAll(async ({ jujuCLI }) => {
    // Give the beforeAll enough time to create the user:
    test.setTimeout(300000);
    actions = new ActionStack(jujuCLI);

    await actions.prepare((add) => {
      owner = add(jujuCLI.createUser(true));
    });
  });

  test.beforeEach(() => {
    addedCredential = null;
  });

  test.afterEach(async ({ jujuCLI }) => {
    // Credentials in this spec are created through the UI, so remove them explicitly by reusing the
    // AddCredential rollback.
    if (addedCredential) {
      const addCredential = new AddCredential(
        jujuCLI,
        owner,
        addedCredential.name,
      );
      await addCredential.rollback(jujuCLI);
    }
  });

  test.afterAll(async () => {
    await actions.rollback();
  });

  test("can add a credential", async ({ page, jujuCLI }) => {
    const name = generateRandomName("credential");
    addedCredential = new CloudCredential(name, jujuCLI.provider, owner);
    await owner.dashboardLogin(page, urls.credentials.index);
    await page
      .getByRole("button", {
        name: CredentialsLabel.ADD_CREDENTIAL,
        exact: true,
      })
      .click();
    await fillAddCredentialForm(page, jujuCLI, name);
    await page
      .getByRole("button", {
        name: AddCredentialPanelLabel.SUBMIT,
        exact: true,
      })
      .click();
    await expect(
      page.locator('[role="status"]', { hasText: `Credential ${name} added` }),
    ).toBeVisible();
    await expect(
      page
        .locator("tr", { hasText: name })
        .and(page.locator("tr", { hasText: jujuCLI.provider })),
    ).toBeInViewport();
  });

  test("shows an error if adding the credential fails", async ({
    page,
    jujuCLI,
  }) => {
    // Credential names can't contain whitespace so the controller rejects this one.
    const name = `${generateRandomName("credential")} with whitespace`;
    await owner.dashboardLogin(page, urls.credentials.index);
    await page
      .getByRole("button", {
        name: CredentialsLabel.ADD_CREDENTIAL,
        exact: true,
      })
      .click();
    await fillAddCredentialForm(page, jujuCLI, name);
    await page
      .getByRole("button", {
        name: AddCredentialPanelLabel.SUBMIT,
        exact: true,
      })
      .click();
    await expect(
      page.locator('[role="status"]', {
        hasText: `Adding credential ${name} failed`,
      }),
    ).toBeVisible();
    await expect(page.locator("tr", { hasText: name })).toHaveCount(0);
  });
});

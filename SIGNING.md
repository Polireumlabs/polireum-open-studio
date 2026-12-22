# Windows installer signing

[Code signing policy](README.md#code-signing-policy) · [Privacy policy](README.md#privacy-policy) · [GitHub Actions](https://github.com/Polireumlabs/polireum-open-studio/actions/workflows/signpath.yml)

## Test a build

Run **SignPath Windows installer** on `main` with the signing box unchecked. GitHub builds from the lockfile, checks the NSIS installer metadata, installs it and starts Studio in smoke-test mode. This run needs no SignPath account, Azure credentials, paid API key or release permissions. It does not publish files.

## Set up after Foundation approval

1. Enable MFA on all team accounts. In SignPath, connect the GitHub.com trusted build system to `Polireumlabs/polireum-open-studio`. Restrict signing to the reviewed workflow on `main`, GitHub-hosted runners and manual approval by the release approver. Use the [Foundation conditions](https://signpath.org/terms) and [GitHub integration guide](https://docs.signpath.io/trusted-build-systems/github).
2. Configure the approved artifact in SignPath using the following ZIP layout. Only the installer built from this project is in scope. Exclude upstream executables and DLLs from signing.

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <parameters>
    <parameter name="version" required="true" />
  </parameters>
  <zip-file>
    <pe-file path="Polireum-Open-Studio-Windows.exe"
             product-name="Polireum Open Studio" product-version="${version}">
      <authenticode-sign />
    </pe-file>
  </zip-file>
</artifact-configuration>
```

3. Create a GitHub Actions environment named `signpath` restricted to the `main` branch. Store a **submitter-only** token as the environment secret `SIGNPATH_API_TOKEN`. Never commit or paste credentials into tickets. Set environment variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG` and `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` to the approved values. Keep approval authority separate from the token.
4. Confirm the Foundation has accepted the privacy disclosures and installation behavior before requesting a signature. Studio loads the model catalog at launch and can reconnect with a user-saved key. If installation-time consent or opt-out is required, implement it before signing.

## Review a signed candidate

Run the workflow on a reviewed commit with signing checked. Review the exact commit, dependency lockfile, workflow, version and GitHub run in SignPath before granting approval. The workflow waits up to 25 minutes for approval. Reject any unexpected request.

Only use the `signed-installer-` artifact from a successful signing job. The job checks Windows trust, a timestamp, the SignPath Foundation publisher and the product name and version. Test the downloaded installer on a clean Windows machine and verify its SHA-256 before publishing a new release with a link to the code signing policy. Do not overwrite existing beta downloads or describe earlier versions as signed. The separate Azure workflow is independent.

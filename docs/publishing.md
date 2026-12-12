# Put the source on GitHub

## Prepare the files

Extract the source ZIP. Open the folder that contains `package.json`, `package-lock.json` and `README.md`. That folder's contents belong at the repository root. Include the hidden `.github` directory and `.gitignore` file. Preserve the source tree, tests, documentation and lockfile.

Run the local check before uploading.

```sh
npm ci --ignore-scripts
npm run check
```

The local check creates `node_modules/` and `dist/`. Keep both out of the upload. For the website, extract the original ZIP into a fresh folder after running the checks.

## Upload from the GitHub website

1. Create a new public repository on GitHub. To start with an empty repository, leave GitHub's README, license and gitignore initialization unchecked.
2. Use the upload option on the repository's setup page. If the repository already has a branch, use **Add file → Upload files**. Upload the contents of the fresh folder, including `.github/` and `.gitignore`. Preserve the directory structure and exclude `node_modules/` and `dist/`.
3. Verify that GitHub shows `package.json`, `.gitignore` and `.github/workflows/ci.yml` at the expected paths. Use the Git route below if the file picker omits hidden files or directories.
4. Commit to `main`. On the **Actions** tab, check that **CI** runs. Its workflow uses Node 24, installs the lockfile and runs `npm run check` for pushes to `main` and pull requests.

See [GitHub's file upload guide](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository).

## Push using Git

Create an empty public repository on GitHub and copy its remote URL. Authenticate Git with your own GitHub account and run these commands from the extracted source folder. Replace `<repository-url>` with that URL.

```sh
git init -b main
git add .
git status --short
git commit -m "Initial release"
git remote add origin '<repository-url>'
git push -u origin main
```

Review the staged files before committing. The `.gitignore` file excludes installed dependencies and local build output. See [GitHub's guide to adding locally hosted code](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github).

After the first push, enable private vulnerability reporting in the public repository settings so reporters can use the process in [SECURITY.md](../SECURITY.md). See [GitHub's setup instructions](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository).

The repository contains the source. For a local npm tarball, follow the [quickstart](quickstart.md#install-a-local-package).

# Contributing

Use Node.js 24.12.0 or newer and install the locked development dependencies.

```sh
npm ci --ignore-scripts
npm run check
```

The check runs strict TypeScript checking, builds the sources and runs the Node test suite. For a targeted test, build once and run the matching file. For example, run `node --test dist/tests/recurrence.test.js` after changing local recurrence.

Run `npm run demo` to check browser changes. Playwright is a pinned development dependency. Install Chromium once, then run the existing browser smoke suite:

```sh
npx --no-install playwright install chromium
npm run smoke:browser
```

On Linux CI, use `npx --no-install playwright install --with-deps chromium` to install browser system dependencies too. For an installation outside the project, set `PLAYWRIGHT_MODULE` to the absolute path of the Playwright entry module. Use `PLAYWRIGHT_EXECUTABLE_PATH` if the browser is supplied separately.

CI runs the `check` job on every pull request and main push. The separate `browser` job runs the smoke suite for runtime, demo, test, dependency, workflow, and other non-documentation changes. Documentation-only changes complete that job without installing Chromium. Missing comparison history defaults to running the browser suite. Before merge, require successful `check` and `browser` checks on the current candidate; repository branch rules configure that requirement separately from this workflow.

In a pull request, describe the observed behavior, the change and the checks you ran. Use small scenarios to reproduce simulation bugs and record the exact event or timestamp where the result diverges. Update the documentation or examples when public behavior changes. Report security issues privately through the process in [SECURITY.md](SECURITY.md).

The project uses the [MIT license](LICENSE).

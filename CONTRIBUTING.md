# Contributing

Use Node.js 24.12.0 or newer and install the locked development dependencies.

```sh
npm ci --ignore-scripts
npm run check
```

The check runs strict TypeScript checking, builds the sources and runs the Node test suite. For a targeted test, build once and run the matching file. For example, run `node --test dist/tests/recurrence.test.js` after changing local recurrence.

Run `npm run demo` to check browser changes. The optional `npm run smoke:browser` script needs Playwright and Chromium. For an installation outside the project, set `PLAYWRIGHT_MODULE` to the absolute path of the Playwright entry module. Use `PLAYWRIGHT_EXECUTABLE_PATH` if the browser is supplied separately.

In a pull request, describe the observed behavior, the change and the checks you ran. Use small scenarios to reproduce simulation bugs and record the exact event or timestamp where the result diverges. Update the documentation or examples when public behavior changes. Report security issues privately through the process in [SECURITY.md](SECURITY.md).

The project uses the [MIT license](LICENSE).

#/bin/bash

cd hass_frontend/ || { echo "Error, please run script from root of the git project."; exit 1; }

# *.map: source maps of an older build would stay otherwise, the build brings none
rm -rf frontend_* static *.py *.html py.typed robots.txt *.js *.map

cp -r ../../home-assistant-polymer/hass_frontend/* .
# will try to read version from this:
cat ../../home-assistant-polymer/pyproject.toml | grep version | cut -d'"' -f2 > version.txt

cd ../

npm run rename

# The adapter shows its own logo on the launch screen and its own page behind "Forgot password?" of the login
# page, without a change of the fork. Both hang on names the frontend chose - this test fails if they changed.
npx mocha --require test/ts-env-setup.js --require tsx/cjs --require test/mocha.setup.js src/lib/frontendOverrides.test.ts \
  || echo "ATTENTION: the new frontend names the logo of the launch screen or the link \"Forgot password?\" differently. See src/lib/frontendOverrides.test.ts and step 9 of the update steps in README.md."

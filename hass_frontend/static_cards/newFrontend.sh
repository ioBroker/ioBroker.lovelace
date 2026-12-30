#/bin/bash

cd hass_frontend/ || { echo "Error, please run script from root of the git project."; exit 1; }

# *.map: source maps of an older build would stay otherwise, the build brings none
rm -rf frontend_* static *.py *.html py.typed robots.txt *.js *.map

cp -r ../../home-assistant-polymer/hass_frontend/* .
# will try to read version from this:
cat ../../home-assistant-polymer/pyproject.toml | grep version | cut -d'"' -f2 > version.txt

cd ../

npm run rename
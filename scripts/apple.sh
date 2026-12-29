#!/bin/sh
# Builds the iPhone app. Needs a Mac with Xcode 26. `sh scripts/apple.sh` makes a test build for the simulator that
# talks to a server on this computer; `sh scripts/apple.sh release` makes the one for everybody, without Apple's
# signature: whoever installs it signs it with their own account.
set -e
cd "$(dirname "$0")/../apps/mobile"
V=$(node -p "require('./package.json').version"); B=$(node -p "const [a,b,c]='$V'.split('.').map(Number); a*10000+b*100+c")
if [ "$1" = release ]; then NATIVE=1 npx vite build; else VITE_SERVER="${VITE_SERVER:-http://localhost:8787}" NATIVE=1 npx vite build; fi
npx cap sync ios
cd ios/App
if [ "$1" = release ]; then
  xcodebuild -quiet -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build MARKETING_VERSION="$V" CURRENT_PROJECT_VERSION="$B" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
  rm -rf build/Payload build/Sigilo.ipa; mkdir build/Payload; cp -R build/Build/Products/Release-iphoneos/App.app build/Payload/; cd build; zip -qry Sigilo.ipa Payload; ls -la Sigilo.ipa
else
  xcodebuild -quiet -project App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath build MARKETING_VERSION="$V" CURRENT_PROJECT_VERSION="$B" ONLY_ACTIVE_ARCH=YES ARCHS="$(uname -m)" build
  # Only the test build may talk without encryption, and only with this computer.
  P=build/Build/Products/Debug-iphonesimulator/App.app/Info.plist; /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$P"; ls -d build/Build/Products/Debug-iphonesimulator/App.app
fi

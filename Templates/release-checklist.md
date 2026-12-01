# Account checks before each submission

Copy this into your app's repo and run it on the build you are about to submit, not on a development
build. Each line is something App Review looks for and rejects when it is missing.

## In the app

- [ ] **Delete account is reachable.** Signed in, you can get from the first screen to the delete
      sheet without leaving the app, and the delete goes through.
- [ ] **A deleted account cannot sign in.** Delete a test account, then try to sign in with it. The
      app refuses and says why.
- [ ] **Privacy and support links work.** The two rows in the app open the right pages.

## On the web

- [ ] **`/privacy` and `/support` open signed out.** Load both in a private browser window. Neither
      redirects to sign-in.
- [ ] **The support page has a way to reach you** that somebody reads.

## In the project

- [ ] **The privacy manifest matches the App Privacy answers.** Read `PrivacyInfo.xcprivacy` beside the
      answers in App Store Connect. Every data type in one is in the other.
- [ ] **`ITSAppUsesNonExemptEncryption` is set** in `Info.plist`, so the build is not held waiting for
      an export compliance answer.

## In App Store Connect

- [ ] **The review notes carry a demo sign-in** that works on the production server.
- [ ] **The demo account has data in it.** Sign in with it yourself: the reviewer should see a used
      app, not empty screens.

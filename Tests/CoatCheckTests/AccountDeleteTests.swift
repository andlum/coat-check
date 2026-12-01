import SwiftUI
import Testing

@testable import CoatCheck

@Suite struct AccountDeleteCopyTests {
    @Test func standardBodySaysWhatGoesWhenAndHowToUndoIt() {
        let copy = AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: false)
        #expect(
            copy.body
                == "You'll be signed out everywhere, and connected apps lose access. "
                + "For 30 days, support can restore the account if you ask. "
                + "After that, your account and everything in it are erased for good.")
    }

    @Test func subscriptionSentenceAppearsOnlyWhenAsked() {
        let with = AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: true)
        let without = AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: false)
        #expect(with.body.contains("lose access. Your subscription won't renew. For 30 days"))
        #expect(!without.body.contains("subscription"))
    }

    @Test func daysFollowTheNumberPassedIn() {
        let copy = AccountDeleteCopy.standard(appName: "Example", eraseAfterDays: 14, mentionsSubscription: false)
        #expect(copy.body.contains("For 14 days,"))
        #expect(copy.signInDeleted.contains("14 days"))
        #expect(!copy.body.contains("30"))

        let one = AccountDeleteCopy.standard(appName: "Example", eraseAfterDays: 1, mentionsSubscription: false)
        #expect(one.body.contains("For 1 day,"))
    }

    @Test func namesTheAppAndLeavesNoLineEmpty() {
        let copy = AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: false)
        #expect(copy.title == "Delete your Example account?")
        #expect(copy.signInDeleted.contains("Example"))
        for line in [copy.title, copy.body, copy.offline, copy.failed, copy.keep, copy.delete, copy.deleting, copy.signInDeleted] {
            #expect(!line.isEmpty)
        }
        #expect(copy.keep != copy.delete)
    }

    @Test func anyLineCanBeChanged() {
        var copy = AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: false)
        copy.keep = "Never mind"
        #expect(copy != AccountDeleteCopy.standard(appName: "Example", mentionsSubscription: false))
        #expect(copy.keep == "Never mind")
    }
}

@Suite struct CanDeleteAccountTests {
    @Test(arguments: [
        (true, false, true),
        (true, true, false),
        (false, false, false),
        (false, true, false),
    ])
    func onlyOnlineAndNotAlreadyDeleting(online: Bool, deleting: Bool, expected: Bool) {
        #expect(canDeleteAccount(online: online, deleting: deleting) == expected)
    }
}

private struct ServerSaidNo: Error {}

/// An app's own button styles, as it would pass them to the sheet.
private struct QuietButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.padding() }
}
private struct LoudButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.padding().bold() }
}

@MainActor @Suite struct RunAccountDeleteTests {
    @Test func deletesThenCleansUpThenSignsOut() async {
        var calls: [String] = []
        let deleted = await runAccountDelete(
            delete: { calls.append("delete") },
            beforeSignOut: { calls.append("beforeSignOut") },
            signOut: { calls.append("signOut") }
        )
        #expect(deleted)
        #expect(calls == ["delete", "beforeSignOut", "signOut"])
    }

    @Test func beforeSignOutIsOptional() async {
        var calls: [String] = []
        let deleted = await runAccountDelete(
            delete: { calls.append("delete") },
            signOut: { calls.append("signOut") }
        )
        #expect(deleted)
        #expect(calls == ["delete", "signOut"])
    }

    @Test func aFailedDeleteSignsNobodyOut() async {
        var calls: [String] = []
        let deleted = await runAccountDelete(
            delete: {
                calls.append("delete")
                throw ServerSaidNo()
            },
            beforeSignOut: { calls.append("beforeSignOut") },
            signOut: { calls.append("signOut") }
        )
        #expect(!deleted)
        #expect(calls == ["delete"])
    }
}

@MainActor @Suite struct ViewTests {
    let style = CoatCheckStyle(ink: .primary, inkSecondary: .secondary, danger: .red, surface: .white)

    @Test func styleKeepsTheFourColours() {
        #expect(style.ink == .primary)
        #expect(style.inkSecondary == .secondary)
        #expect(style.danger == .red)
        #expect(style.surface == .white)
    }

    @Test func sheetBuildsWithAnAppsOwnButtonStylesAndDelete() {
        var signedOut = false
        let sheet = DeleteAccountSheet(
            copy: .standard(appName: "Example", mentionsSubscription: true),
            style: style,
            keepStyle: QuietButton(),
            destroyStyle: LoudButton(),
            online: true,
            delete: {
                await runAccountDelete(delete: {}, signOut: { signedOut = true })
            }
        )
        _ = sheet.body
        #expect(!signedOut)
    }

    @Test func linkRowsBuild() throws {
        let rows = AccountLinkRows(
            privacy: try #require(URL(string: "https://example.com/privacy")),
            support: try #require(URL(string: "https://example.com/support")),
            style: style
        )
        _ = rows.body
    }
}

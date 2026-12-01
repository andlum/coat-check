/// Every line of text the delete-account flow shows.
///
/// Start from ``standard(appName:eraseAfterDays:mentionsSubscription:)`` and change any line you like.
public struct AccountDeleteCopy: Sendable, Equatable {
    /// The sheet's heading.
    public var title: String
    /// What deleting does, in full, before the person decides.
    public var body: String
    /// Shown when the phone is offline, which is why the delete button is off.
    public var offline: String
    /// Shown when the delete was tried and did not go through.
    public var failed: String
    /// The first button: back out.
    public var keep: String
    /// The second button: delete.
    public var delete: String
    /// The delete button's label while the delete is running.
    public var deleting: String
    /// For your sign-in screen, when the server refuses a deleted account.
    public var signInDeleted: String

    public init(
        title: String, body: String, offline: String, failed: String,
        keep: String, delete: String, deleting: String, signInDeleted: String
    ) {
        self.title = title
        self.body = body
        self.offline = offline
        self.failed = failed
        self.keep = keep
        self.delete = delete
        self.deleting = deleting
        self.signInDeleted = signInDeleted
    }

    /// Plain wording that says what Apple's reviewers look for: what goes, when, and how to undo it.
    ///
    /// - Parameters:
    ///   - appName: The app's name as the person knows it.
    ///   - eraseAfterDays: Days before a deleted account is erased. Keep it equal to the server's number.
    ///   - mentionsSubscription: Adds "Your subscription won't renew." Pass true only if deleting the
    ///     account really does stop the renewal.
    public static func standard(
        appName: String,
        eraseAfterDays: Int = CoatCheck.eraseAfterDays,
        mentionsSubscription: Bool
    ) -> AccountDeleteCopy {
        let days = eraseAfterDays == 1 ? "1 day" : "\(eraseAfterDays) days"
        let subscription = mentionsSubscription ? " Your subscription won't renew." : ""
        return AccountDeleteCopy(
            title: "Delete your \(appName) account?",
            body: "You'll be signed out everywhere, and connected apps lose access.\(subscription) "
                + "For \(days), support can restore the account if you ask. "
                + "After that, your account and everything in it are erased for good.",
            offline: "You're offline. Connect to the internet to delete your account.",
            failed: "That didn't go through, and your account is unchanged. Try again.",
            keep: "Keep account",
            delete: "Delete account",
            deleting: "Deleting…",
            signInDeleted: "This \(appName) account was deleted. "
                + "Support can restore it for \(days) after the delete."
        )
    }
}

/// Whether the delete button can be tapped: only online, and only when a delete is not already running.
public func canDeleteAccount(online: Bool, deleting: Bool) -> Bool {
    online && !deleting
}

/// Runs a delete in the one safe order: `delete`, then `beforeSignOut`, then `signOut`.
///
/// If `delete` throws, this returns false and runs neither of the others, so a failed delete never
/// signs the person out or clears anything on the phone.
///
/// - Parameters:
///   - delete: Asks the server to delete the account.
///   - beforeSignOut: Clean-up that needs the session, such as wiping local data.
///   - signOut: Ends the session on the phone.
/// - Returns: True when the account was deleted.
public func runAccountDelete(
    isolation: isolated (any Actor)? = #isolation,
    delete: () async throws -> Void,
    beforeSignOut: () async -> Void = {},
    signOut: () async -> Void
) async -> Bool {
    do {
        try await delete()
    } catch {
        return false
    }
    await beforeSignOut()
    await signOut()
    return true
}

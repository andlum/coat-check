import SwiftUI

/// The four colours the views use. Pass your app's own.
public struct CoatCheckStyle: Sendable {
    /// Headings and row labels.
    public var ink: Color
    /// Body text and row icons.
    public var inkSecondary: Color
    /// The error line and the delete button's tint.
    public var danger: Color
    /// The sheet's background.
    public var surface: Color

    public init(ink: Color, inkSecondary: Color, danger: Color, surface: Color) {
        self.ink = ink
        self.inkSecondary = inkSecondary
        self.danger = danger
        self.surface = surface
    }
}

/// The confirmation a person sees before their account is deleted. Present it in a `.sheet`.
///
/// Keep is the first button and delete the second. While the phone is offline the delete button is
/// off and a line says why. While the delete runs, both buttons are off and the sheet cannot be
/// swiped away. If the delete fails, the sheet stays open and says so.
public struct DeleteAccountSheet<Keep: ButtonStyle, Destroy: ButtonStyle>: View {
    private let copy: AccountDeleteCopy
    private let style: CoatCheckStyle
    private let keepStyle: Keep
    private let destroyStyle: Destroy
    private let online: Bool
    private let delete: @MainActor () async -> Bool

    @Environment(\.dismiss) private var dismiss
    @State private var deleting = false
    @State private var failed = false

    /// - Parameters:
    ///   - delete: Deletes the account and signs out; ``runAccountDelete(isolation:delete:beforeSignOut:signOut:)``
    ///     does both in the right order. Return false to keep the sheet open with `copy.failed`.
    public init(
        copy: AccountDeleteCopy,
        style: CoatCheckStyle,
        keepStyle: Keep,
        destroyStyle: Destroy,
        online: Bool,
        delete: @escaping @MainActor () async -> Bool
    ) {
        self.copy = copy
        self.style = style
        self.keepStyle = keepStyle
        self.destroyStyle = destroyStyle
        self.online = online
        self.delete = delete
    }

    public var body: some View {
        let canDelete = canDeleteAccount(online: online, deleting: deleting)

        VStack(alignment: .leading, spacing: 16) {
            Text(copy.title)
                .font(.title2.weight(.semibold))
                .foregroundStyle(style.ink)
                .accessibilityAddTraits(.isHeader)

            Text(copy.body)
                .font(.body)
                .foregroundStyle(style.inkSecondary)

            if !online {
                Text(copy.offline)
                    .font(.footnote)
                    .foregroundStyle(style.inkSecondary)
                    .accessibilityIdentifier("deleteAccountOffline")
            }

            if failed {
                Text(copy.failed)
                    .font(.footnote)
                    .foregroundStyle(style.danger)
                    .accessibilityIdentifier("deleteAccountError")
            }

            VStack(spacing: 12) {
                Button(copy.keep) { dismiss() }
                    .buttonStyle(keepStyle)
                    .disabled(deleting)
                    .accessibilityIdentifier("deleteAccountKeep")

                Button(deleting ? copy.deleting : copy.delete, role: .destructive) {
                    Task { await confirm() }
                }
                .buttonStyle(destroyStyle)
                .tint(style.danger)
                .disabled(!canDelete)
                .opacity(canDelete ? 1 : 0.5)
                .accessibilityIdentifier("deleteAccountConfirm")
            }
            .frame(maxWidth: .infinity)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(style.surface)
        .interactiveDismissDisabled(deleting)
    }

    private func confirm() async {
        guard canDeleteAccount(online: online, deleting: deleting) else { return }
        deleting = true
        failed = false
        let deleted = await delete()
        deleting = false
        if deleted {
            dismiss()
        } else {
            failed = true
        }
    }
}

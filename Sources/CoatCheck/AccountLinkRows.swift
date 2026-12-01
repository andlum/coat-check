import SwiftUI

/// The two links Apple expects to find inside the app: the privacy policy and support.
///
/// Two rows, with no container of their own, so they sit in a `List`, a `Form` or a plain stack.
public struct AccountLinkRows: View {
    private let privacy: URL
    private let support: URL
    private let style: CoatCheckStyle

    public init(privacy: URL, support: URL, style: CoatCheckStyle) {
        self.privacy = privacy
        self.support = support
        self.style = style
    }

    public var body: some View {
        row("Privacy Policy", icon: "hand.raised", to: privacy)
            .accessibilityIdentifier("accountPrivacyLink")
        row("Support", icon: "questionmark.circle", to: support)
            .accessibilityIdentifier("accountSupportLink")
    }

    private func row(_ title: String, icon: String, to url: URL) -> some View {
        Link(destination: url) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundStyle(style.inkSecondary)
                    .accessibilityHidden(true)
                Text(title)
                    .foregroundStyle(style.ink)
                Spacer(minLength: 0)
                Image(systemName: "arrow.up.right")
                    .font(.footnote)
                    .foregroundStyle(style.inkSecondary)
                    .accessibilityHidden(true)
            }
        }
    }
}

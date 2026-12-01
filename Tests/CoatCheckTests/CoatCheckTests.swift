import Testing
@testable import CoatCheck

@Test func deletedAccountsWaitThirtyDays() {
    #expect(CoatCheck.eraseAfterDays == 30)
}

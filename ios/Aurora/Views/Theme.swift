import SwiftUI

enum Theme {
    static let bg = Color(red: 5 / 255, green: 7 / 255, blue: 13 / 255)
    static let card = Color.white.opacity(0.05)
    static let line = Color.white.opacity(0.08)
    static let ink2 = Color(red: 163 / 255, green: 173 / 255, blue: 191 / 255)
    static let ink3 = Color(red: 124 / 255, green: 135 / 255, blue: 155 / 255)
    static let aurora = Color(red: 124 / 255, green: 247 / 255, blue: 196 / 255)
    static let auroraDeep = Color(red: 47 / 255, green: 213 / 255, blue: 154 / 255)
    static let violet = Color(red: 185 / 255, green: 162 / 255, blue: 255 / 255)
    static let amber = Color(red: 255 / 255, green: 207 / 255, blue: 122 / 255)
    static let slate = Color(red: 140 / 255, green: 151 / 255, blue: 171 / 255)

    static func color(_ level: VerdictLevel) -> Color {
        switch level {
        case .go: aurora
        case .maybe: amber
        case .unlikely, .no_darkness: slate
        }
    }

    static func scoreColor(_ score: Int) -> Color {
        score >= 50 ? aurora : score >= 25 ? amber : slate.opacity(0.55)
    }
}

struct Card<Content: View>: View {
    let title: String
    var trailing: String? = nil
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.headline)
                Spacer()
                if let trailing { Text(trailing).font(.caption).foregroundStyle(Theme.ink3) }
            }
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.line))
    }
}

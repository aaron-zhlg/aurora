package app.aurora.forecast.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object Palette {
    val bg = Color(0xFF05070D)
    val card = Color.White.copy(alpha = 0.05f)
    val line = Color.White.copy(alpha = 0.08f)
    val ink = Color(0xFFEEF2F8)
    val ink2 = Color(0xFFA3ADBF)
    val ink3 = Color(0xFF7C879B)
    val aurora = Color(0xFF7CF7C4)
    val auroraDeep = Color(0xFF2FD59A)
    val violet = Color(0xFFB9A2FF)
    val amber = Color(0xFFFFCF7A)
    val slate = Color(0xFF8C97AB)

    fun level(l: String): Color = when (l) {
        "go" -> aurora
        "maybe" -> amber
        else -> slate
    }

    fun score(s: Int): Color = if (s >= 50) aurora else if (s >= 25) amber else slate.copy(alpha = 0.55f)
}

@Composable
fun AuroraTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Palette.aurora,
            onPrimary = Palette.bg,
            secondary = Palette.violet,
            background = Palette.bg,
            surface = Palette.bg,
            onBackground = Palette.ink,
            onSurface = Palette.ink,
            surfaceVariant = Color(0xFF101420),
            onSurfaceVariant = Palette.ink2,
            surfaceContainer = Color(0xFF0B0F19),
        ),
        content = content,
    )
}

@Composable
fun Card(title: String, trailing: String? = null, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .background(Palette.card, shape)
            .border(1.dp, Palette.line, shape)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, modifier = Modifier.weight(1f))
            if (trailing != null) Text(trailing, fontSize = 12.sp, color = Palette.ink3)
        }
        content()
    }
}

package gh.voicefinance.app

import android.content.ContentResolver
import android.provider.ContactsContract
import java.util.Locale

/**
 * Searches the phone's own contacts for one spoken name ("Ama"), on the phone. Only the matches
 * leave this file (at most 10): never the whole list. Nothing is stored or logged.
 */
object PhoneContacts {
    const val MAX = 10

    /** A Ghana mobile number as a 10-digit national number ("0558800487"), or null. */
    @JvmStatic
    fun ghanaNational(raw: String): String? {
        var d = raw.filter { it.isDigit() }
        when {
            d.startsWith("00233") -> d = "0" + d.substring(5)
            d.startsWith("233") && d.length == 12 -> d = "0" + d.substring(3)
            d.length == 9 && (d[0] == '2' || d[0] == '5') -> d = "0$d"
        }
        return if (d.length == 10 && d[0] == '0' && (d[1] == '2' || d[1] == '5')) d else null
    }

    /** "ama" matches "Ama Mensah" and "Auntie Ama" (a word starts with it), not "Kwame". */
    @JvmStatic
    fun nameMatches(displayName: String, spoken: String): Boolean {
        val q = spoken.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return false
        val name = displayName.lowercase(Locale.ROOT)
        return name == q || name.split(Regex("[\\s.,'\\-()]+")).any { it.isNotEmpty() && it.startsWith(q) }
    }

    /** Keeps Ghana mobile numbers, one per name and number, at most [MAX]. */
    @JvmStatic
    fun pick(rows: List<Pair<String, String>>, spoken: String): List<Pair<String, String>> {
        val out = LinkedHashMap<String, Pair<String, String>>()
        for ((name, number) in rows) {
            if (!nameMatches(name, spoken)) continue
            val national = ghanaNational(number) ?: continue
            out.putIfAbsent("${name.trim().lowercase(Locale.ROOT)}|$national", name.trim() to national)
            if (out.size == MAX) break
        }
        return out.values.toList()
    }

    /** Escapes LIKE wildcards so the spoken words are matched literally. */
    private fun likeArg(spoken: String): String =
        "%" + spoken.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"

    /** Queries the phone's contacts (needs READ_CONTACTS). Call off the main thread. */
    @JvmStatic
    fun search(resolver: ContentResolver, spoken: String): List<Pair<String, String>> {
        if (spoken.isBlank()) return emptyList()
        val rows = ArrayList<Pair<String, String>>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
        )
        resolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ? ESCAPE '\\'",
            arrayOf(likeArg(spoken)),
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC",
        )?.use { c ->
            val nameCol = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numberCol = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            // Read a few more than MAX: some rows aren't Ghana mobile numbers or don't match by word.
            while (c.moveToNext() && rows.size < 200) {
                val name = if (nameCol >= 0) c.getString(nameCol) else null
                val number = if (numberCol >= 0) c.getString(numberCol) else null
                if (name != null && number != null) rows.add(name to number)
            }
        }
        return pick(rows, spoken)
    }
}

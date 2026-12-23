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

    private val WORD = Regex("[\\s.,'\\-()_/]+")

    /**
     * "ama" matches "Ama Mensah" and "Auntie Ama" (a word starts with it), not "Kwame". Several words
     * ("Kofi Boateng", "Boateng Kofi") match when each one starts a word of the saved name.
     */
    @JvmStatic
    fun nameMatches(displayName: String, spoken: String): Boolean {
        val q = spoken.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return false
        val name = displayName.lowercase(Locale.ROOT)
        if (name == q) return true
        val words = name.split(WORD).filter { it.isNotEmpty() }
        return q.split(WORD).filter { it.isNotEmpty() }.all { part -> words.any { it.startsWith(part) } }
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

    /**
     * Queries the phone's contacts, then the SIM card's own phone book if the phone has nothing
     * (needs READ_CONTACTS). Call off the main thread.
     */
    @JvmStatic
    fun search(resolver: ContentResolver, spoken: String): List<Pair<String, String>> {
        if (spoken.isBlank()) return emptyList()
        val found = pick(phoneRows(resolver, spoken), spoken)
        return found.ifEmpty { pick(simRows(resolver), spoken) }
    }

    /** The SIM card's phone book (contacts saved on the SIM, not in the phone). Empty where the phone doesn't offer it. */
    private fun simRows(resolver: ContentResolver): List<Pair<String, String>> {
        val rows = ArrayList<Pair<String, String>>()
        for (uri in listOf("content://icc/adn", "content://icc/adn/subId/1", "content://icc/adn/subId/2")) {
            try {
                resolver.query(android.net.Uri.parse(uri), null, null, null, null)?.use { c ->
                    val nameCol = c.getColumnIndex("name")
                    val numberCol = c.getColumnIndex("number")
                    while (c.moveToNext() && rows.size < 500) {
                        val name = if (nameCol >= 0) c.getString(nameCol) else null
                        val number = if (numberCol >= 0) c.getString(numberCol) else null
                        if (!name.isNullOrBlank() && !number.isNullOrBlank()) rows.add(name to number)
                    }
                }
            } catch (e: Exception) {
                // No SIM, or this phone keeps the SIM book elsewhere: nothing from it.
            }
        }
        return rows
    }

    private fun phoneRows(resolver: ContentResolver, spoken: String): List<Pair<String, String>> {
        val rows = ArrayList<Pair<String, String>>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
        )
        resolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ? ESCAPE '\\'",
            arrayOf(likeArg(spoken.trim().split(WORD).firstOrNull { it.isNotEmpty() } ?: spoken)),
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
        return rows
    }
}

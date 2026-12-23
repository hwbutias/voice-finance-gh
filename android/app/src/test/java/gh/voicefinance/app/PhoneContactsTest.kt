package gh.voicefinance.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PhoneContactsTest {

    @Test
    fun normalisesGhanaMobileNumbersOnly() {
        assertEquals("0558800487", PhoneContacts.ghanaNational("+233 55 880 0487"))
        assertEquals("0558800487", PhoneContacts.ghanaNational("233558800487"))
        assertEquals("0558800487", PhoneContacts.ghanaNational("00233558800487"))
        assertEquals("0558800487", PhoneContacts.ghanaNational("055-880-0487"))
        assertEquals("0201234567", PhoneContacts.ghanaNational("201234567"))
        assertNull(PhoneContacts.ghanaNational("0302 123 456")) // a landline
        assertNull(PhoneContacts.ghanaNational("+44 7700 900123"))
        assertNull(PhoneContacts.ghanaNational("12345"))
    }

    @Test
    fun matchesByTheStartOfAWord() {
        assertTrue(PhoneContacts.nameMatches("Ama Mensah", "ama"))
        assertTrue(PhoneContacts.nameMatches("Auntie Ama", "Ama"))
        assertTrue(PhoneContacts.nameMatches("Mensah, Ama (work)", "ama"))
        // A full name, in either order, or with a short surname.
        assertTrue(PhoneContacts.nameMatches("Kofi Boateng", "Kofi Boateng"))
        assertTrue(PhoneContacts.nameMatches("Kofi Boateng", "boateng kofi"))
        assertTrue(PhoneContacts.nameMatches("Kofi Boateng", "kofi b"))
        assertFalse(PhoneContacts.nameMatches("Kofi Mensah", "kofi boateng"))
        // Names people save family under.
        assertTrue(PhoneContacts.nameMatches("Mummy ❤", "mum"))
        assertFalse(PhoneContacts.nameMatches("Kwame Boateng", "ama"))
        assertFalse(PhoneContacts.nameMatches("Ama Mensah", " "))
    }

    @Test
    fun keepsGhanaMobilesOnceEachAndAtMostTen() {
        val rows = listOf(
            "Ama Mensah" to "+233558800487",
            "Ama Mensah" to "055 880 0487", // the same number written differently
            "Auntie Ama" to "0201234567",
            "Ama Office" to "0302123456", // landline: dropped
            "Kwame" to "0244001250", // doesn't match
        )
        assertEquals(listOf("Ama Mensah" to "0558800487", "Auntie Ama" to "0201234567"), PhoneContacts.pick(rows, "ama"))
        val many = (1..20).map { "Ama $it" to "02412345${"%02d".format(it)}" }
        assertEquals(PhoneContacts.MAX, PhoneContacts.pick(many, "ama").size)
    }
}

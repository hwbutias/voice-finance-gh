package gh.voicefinance.app.flow

import android.content.Context

/** The app's one lock, kept in the phone's preferences so it survives the app being closed. */
object FlowLocks {
    @Volatile private var lock: PendingApprovalsLock? = null

    @JvmStatic
    fun get(context: Context): PendingApprovalsLock = lock ?: synchronized(this) {
        lock ?: run {
            val prefs = context.applicationContext.getSharedPreferences("vf_pending_approvals", Context.MODE_PRIVATE)
            PendingApprovalsLock(object : PendingApprovalsLock.Store {
                override fun get(key: String): Long? = if (prefs.contains(key)) prefs.getLong(key, 0) else null
                override fun put(key: String, until: Long) { prefs.edit().putLong(key, until).apply() }
                override fun remove(key: String) { prefs.edit().remove(key).apply() }
            }).also { lock = it }
        }
    }
}

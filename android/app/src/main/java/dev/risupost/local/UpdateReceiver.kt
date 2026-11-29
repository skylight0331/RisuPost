package dev.risupost.local

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Install session results (AppUpdater.commitSession) and "this app was updated". Not exported. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            AppUpdater.ACTION_INSTALL_STATUS -> AppUpdater.onInstallStatus(context, intent)
            Intent.ACTION_MY_PACKAGE_REPLACED -> AppUpdater.onReplaced(context)
        }
    }
}

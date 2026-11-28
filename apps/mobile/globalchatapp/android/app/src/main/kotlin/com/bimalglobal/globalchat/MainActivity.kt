package com.bimalglobal.globalchat

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val channelName = "com.bimalglobal.globalchat/permissions"
    private var channel: MethodChannel? = null
    private var receiverRegistered = false

    private val consentLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val sms =
                if (result.resultCode == Activity.RESULT_OK) {
                    result.data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE)
                } else {
                    null
                }
            channel?.invokeMethod("onSms", sms)
        }

    private val smsReceiver =
        object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (SmsRetriever.SMS_RETRIEVED_ACTION != intent.action) return
                val extras: Bundle = intent.extras ?: return
                val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status ?: return
                when (status.statusCode) {
                    CommonStatusCodes.SUCCESS -> {
                        val consentIntent =
                            if (Build.VERSION.SDK_INT >= 33) {
                                extras.getParcelable(
                                    SmsRetriever.EXTRA_CONSENT_INTENT,
                                    Intent::class.java,
                                )
                            } else {
                                @Suppress("DEPRECATION")
                                extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT)
                            }
                        try {
                            if (consentIntent != null) {
                                consentLauncher.launch(consentIntent)
                            } else {
                                channel?.invokeMethod("onSms", null)
                            }
                        } catch (_: ActivityNotFoundException) {
                            channel?.invokeMethod("onSms", null)
                        }
                    }
                    CommonStatusCodes.TIMEOUT -> channel?.invokeMethod("onSms", null)
                }
            }
        }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
        channel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "sdkInt" -> result.success(Build.VERSION.SDK_INT)
                "startSmsConsent" -> {
                    startSmsConsent()
                    result.success(true)
                }
                "stopSmsConsent" -> {
                    stopSmsConsent()
                    result.success(null)
                }
                "deviceContacts" -> result.success(deviceContacts())
                else -> result.notImplemented()
            }
        }
    }

    override fun onDestroy() {
        stopSmsConsent()
        super.onDestroy()
    }

    private fun startSmsConsent() {
        stopSmsConsent()
        SmsRetriever.getClient(this).startSmsUserConsent(null)
        val filter = IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(
                smsReceiver,
                filter,
                SmsRetriever.SEND_PERMISSION,
                null,
                Context.RECEIVER_EXPORTED,
            )
        } else {
            registerReceiver(smsReceiver, filter, SmsRetriever.SEND_PERMISSION, null)
        }
        receiverRegistered = true
    }

    private fun stopSmsConsent() {
        if (!receiverRegistered) return
        try {
            unregisterReceiver(smsReceiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered.
        }
        receiverRegistered = false
    }

    private fun deviceContacts(): List<Map<String, String>> {
        if (ContextCompat.checkSelfPermission(
                this,
                android.Manifest.permission.READ_CONTACTS,
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return emptyList()
        }
        val items = LinkedHashMap<String, Map<String, String>>()
        contentResolver
            .query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                ),
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE LOCALIZED ASC",
            )?.use { cursor ->
                val nameIdx =
                    cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numberIdx =
                    cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (cursor.moveToNext() && items.size < 400) {
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx).orEmpty() else ""
                    val number = if (numberIdx >= 0) cursor.getString(numberIdx).orEmpty() else ""
                    val phone = number.filter { it.isDigit() || it == '+' }
                    if (phone.length < 7) continue
                    items.putIfAbsent(phone, mapOf("name" to name.ifBlank { phone }, "phone" to phone))
                }
            }
        return items.values.toList()
    }
}

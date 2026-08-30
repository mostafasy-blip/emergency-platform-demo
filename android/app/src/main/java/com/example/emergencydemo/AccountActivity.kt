package com.example.emergencydemo

import android.app.Activity
import android.app.DatePickerDialog
import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import com.example.emergencydemo.models.AccountAuth
import com.example.emergencydemo.net.ApiClient
import com.example.emergencydemo.storage.DevicePrefs
import com.example.emergencydemo.util.BackgroundTask
import java.util.Calendar

/**
 * Account screen: register a brand-new account (name + password + optional
 * medical/emergency fields) or log into an existing one. This is the ONLY
 * place accounts are created or authenticated - per the explicit design
 * decision behind this feature, the operator dashboard has no login of its
 * own and never will (see backend SECURITY NOTE).
 *
 * Reached from HomeActivity whenever there is no stored account (first
 * launch, or after the operator dashboard's "إعادة ضبط الديمو" wiped this
 * device's account server-side) - see HomeActivity.goToAccountScreen().
 * On success this screen stores the returned deviceId/token/name in
 * DevicePrefs and hands off to HomeActivity.
 */
class AccountActivity : Activity() {

    private lateinit var prefs: DevicePrefs

    private lateinit var registerTabButton: Button
    private lateinit var loginTabButton: Button
    private lateinit var nameInput: EditText
    private lateinit var passwordInput: EditText
    private lateinit var medicalFieldsGroup: LinearLayout
    private lateinit var bloodTypeSpinner: Spinner
    private lateinit var chronicConditionsContainer: LinearLayout
    private lateinit var addChronicConditionButton: TextView
    private lateinit var allergiesContainer: LinearLayout
    private lateinit var addAllergyButton: TextView
    private lateinit var emergencyContactInput: EditText
    private lateinit var medicalNotesInput: EditText
    private lateinit var personalFieldsGroup: LinearLayout
    private lateinit var nationalIdInput: EditText
    private lateinit var dateOfBirthInput: TextView
    private lateinit var genderMaleButton: Button
    private lateinit var genderFemaleButton: Button
    private lateinit var personalPhoneInput: EditText
    private lateinit var addressInput: EditText
    private lateinit var submitButton: Button
    private lateinit var accountErrorText: TextView

    private var isRegisterMode = true
    // null = not chosen; the field is optional, so no gender is selected by default.
    private var selectedGender: String? = null
    private var selectedDateOfBirth: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_account)

        prefs = DevicePrefs(this)

        registerTabButton = findViewById(R.id.registerTabButton)
        loginTabButton = findViewById(R.id.loginTabButton)
        nameInput = findViewById(R.id.nameInput)
        passwordInput = findViewById(R.id.passwordInput)
        medicalFieldsGroup = findViewById(R.id.medicalFieldsGroup)
        bloodTypeSpinner = findViewById(R.id.bloodTypeSpinner)
        chronicConditionsContainer = findViewById(R.id.chronicConditionsContainer)
        addChronicConditionButton = findViewById(R.id.addChronicConditionButton)
        allergiesContainer = findViewById(R.id.allergiesContainer)
        addAllergyButton = findViewById(R.id.addAllergyButton)
        emergencyContactInput = findViewById(R.id.emergencyContactInput)
        medicalNotesInput = findViewById(R.id.medicalNotesInput)
        personalFieldsGroup = findViewById(R.id.personalFieldsGroup)
        nationalIdInput = findViewById(R.id.nationalIdInput)
        dateOfBirthInput = findViewById(R.id.dateOfBirthInput)
        genderMaleButton = findViewById(R.id.genderMaleButton)
        genderFemaleButton = findViewById(R.id.genderFemaleButton)
        personalPhoneInput = findViewById(R.id.personalPhoneInput)
        addressInput = findViewById(R.id.addressInput)
        submitButton = findViewById(R.id.submitButton)
        accountErrorText = findViewById(R.id.accountErrorText)

        val bloodTypeAdapter = ArrayAdapter(
            this,
            R.layout.spinner_selected_item,
            resources.getStringArray(R.array.blood_type_options)
        )
        bloodTypeAdapter.setDropDownViewResource(R.layout.spinner_dropdown_item)
        bloodTypeSpinner.adapter = bloodTypeAdapter

        // Both "add another" lists start with exactly one (empty) row -
        // never zero, so there is always something to type into right away.
        addDynamicRow(chronicConditionsContainer, getString(R.string.account_chronic_hint))
        addDynamicRow(allergiesContainer, getString(R.string.account_allergies_hint))

        registerTabButton.setOnClickListener { setMode(register = true) }
        loginTabButton.setOnClickListener { setMode(register = false) }
        dateOfBirthInput.setOnClickListener { showDatePicker() }
        genderMaleButton.setOnClickListener { setGender(getString(R.string.account_gender_male)) }
        genderFemaleButton.setOnClickListener { setGender(getString(R.string.account_gender_female)) }
        addChronicConditionButton.setOnClickListener {
            addDynamicRow(chronicConditionsContainer, getString(R.string.account_chronic_hint))
        }
        addAllergyButton.setOnClickListener {
            addDynamicRow(allergiesContainer, getString(R.string.account_allergies_hint))
        }
        submitButton.setOnClickListener { onSubmit() }

        setMode(register = true)
    }

    // ---- "Add another" dynamic rows (chronic conditions / allergies) ---------
    //
    // Kept deliberately simple: each row is just an EditText + a small remove
    // affordance (row_dynamic_field.xml), inflated straight into the
    // container LinearLayout. On submit, collectDynamicValues() joins every
    // non-blank row into ONE string with "، " - the backend keeps a single
    // TEXT column per field (see db.js), so this is purely a client-side
    // convenience for entering more than one condition/medication cleanly.

    private fun addDynamicRow(container: LinearLayout, hint: String) {
        val row = LayoutInflater.from(this).inflate(R.layout.row_dynamic_field, container, false)
        val input = row.findViewById<EditText>(R.id.dynamicFieldInput)
        val remove = row.findViewById<View>(R.id.dynamicFieldRemove)
        input.hint = hint
        remove.setOnClickListener {
            // Never remove the very last row - clear it instead, so the
            // section never collapses to "nothing to type into".
            if (container.childCount > 1) {
                container.removeView(row)
            } else {
                input.setText("")
            }
        }
        container.addView(row)
    }

    private fun collectDynamicValues(container: LinearLayout): String? {
        val values = mutableListOf<String>()
        for (i in 0 until container.childCount) {
            val input = container.getChildAt(i).findViewById<EditText>(R.id.dynamicFieldInput)
            val text = input.text.toString().trim()
            if (text.isNotEmpty()) values.add(text)
        }
        return if (values.isEmpty()) null else values.joinToString("، ")
    }

    private fun setMode(register: Boolean) {
        isRegisterMode = register
        medicalFieldsGroup.visibility = if (register) View.VISIBLE else View.GONE
        personalFieldsGroup.visibility = if (register) View.VISIBLE else View.GONE
        submitButton.text = getString(
            if (register) R.string.account_register_button else R.string.account_login_button
        )
        registerTabButton.background = getDrawable(if (register) R.drawable.bg_tab_active else R.drawable.bg_tab_inactive)
        registerTabButton.setTextColor(getColor(if (register) R.color.backgroundLight else R.color.mutedText))
        loginTabButton.background = getDrawable(if (!register) R.drawable.bg_tab_active else R.drawable.bg_tab_inactive)
        loginTabButton.setTextColor(getColor(if (!register) R.color.backgroundLight else R.color.mutedText))
        accountErrorText.visibility = View.GONE
    }

    // ---- Personal-info controls that aren't plain EditText -----------------

    /** Opens the platform's own date picker - no extra library needed. */
    private fun showDatePicker() {
        val calendar = Calendar.getInstance()
        DatePickerDialog(
            this,
            { _, year, month, dayOfMonth ->
                // Stored/sent as a plain ISO "yyyy-MM-dd" string - simple,
                // unambiguous, and consistent with the rest of this
                // hand-rolled JSON API (no date library needed for this).
                selectedDateOfBirth = String.format("%04d-%02d-%02d", year, month + 1, dayOfMonth)
                dateOfBirthInput.text = selectedDateOfBirth
                dateOfBirthInput.setTextColor(getColor(R.color.textPrimary))
            },
            calendar.get(Calendar.YEAR) - 25,
            calendar.get(Calendar.MONTH),
            calendar.get(Calendar.DAY_OF_MONTH)
        ).apply {
            datePicker.maxDate = System.currentTimeMillis()
        }.show()
    }

    private fun setGender(gender: String) {
        // Tapping the already-selected option again deselects it - gender is
        // optional, so the user must be able to clear their choice too.
        selectedGender = if (selectedGender == gender) null else gender
        val maleSelected = selectedGender == getString(R.string.account_gender_male)
        val femaleSelected = selectedGender == getString(R.string.account_gender_female)
        genderMaleButton.background = getDrawable(if (maleSelected) R.drawable.bg_tab_active else R.drawable.bg_tab_inactive)
        genderMaleButton.setTextColor(getColor(if (maleSelected) R.color.backgroundLight else R.color.mutedText))
        genderFemaleButton.background = getDrawable(if (femaleSelected) R.drawable.bg_tab_active else R.drawable.bg_tab_inactive)
        genderFemaleButton.setTextColor(getColor(if (femaleSelected) R.color.backgroundLight else R.color.mutedText))
    }

    private fun onSubmit() {
        val name = nameInput.text.toString().trim()
        val password = passwordInput.text.toString()

        if (name.isEmpty()) {
            showError(getString(R.string.account_error_name_required))
            return
        }
        if (password.length < 4) {
            showError(getString(R.string.account_error_password_too_short))
            return
        }

        accountErrorText.visibility = View.GONE
        submitButton.isEnabled = false

        if (isRegisterMode) {
            val selectedBloodType = bloodTypeSpinner.selectedItem as? String
            val bloodType = selectedBloodType?.takeIf { it != getString(R.string.blood_type_unspecified) }
            val chronicConditions = collectDynamicValues(chronicConditionsContainer)
            val allergies = collectDynamicValues(allergiesContainer)
            val emergencyContact = emergencyContactInput.text.toString().trim()
            val medicalNotes = medicalNotesInput.text.toString().trim()
            val nationalId = nationalIdInput.text.toString().trim()
            val personalPhone = personalPhoneInput.text.toString().trim()
            val address = addressInput.text.toString().trim()
            BackgroundTask.run(
                work = {
                    ApiClient.registerAccount(
                        name = name,
                        password = password,
                        bloodType = bloodType,
                        chronicConditions = chronicConditions,
                        allergies = allergies,
                        emergencyContact = emergencyContact.ifBlank { null },
                        medicalNotes = medicalNotes.ifBlank { null },
                        nationalId = nationalId.ifBlank { null },
                        dateOfBirth = selectedDateOfBirth,
                        gender = selectedGender,
                        personalPhone = personalPhone.ifBlank { null },
                        address = address.ifBlank { null }
                    )
                },
                onResult = { result -> handleAuthResult(result) }
            )
        } else {
            BackgroundTask.run(
                work = { ApiClient.login(name, password) },
                onResult = { result -> handleAuthResult(result) }
            )
        }
    }

    private fun handleAuthResult(result: Result<String>) {
        submitButton.isEnabled = true
        result.onSuccess { json ->
            try {
                val auth = AccountAuth.fromJson(json)
                prefs.deviceId = auth.deviceId
                prefs.token = auth.token
                prefs.name = auth.name
                goToHome()
            } catch (e: Exception) {
                showError(getString(R.string.error_invalid_response))
            }
        }
        result.onFailure { error -> showError(describeAuthError(error)) }
    }

    private fun describeAuthError(error: Throwable): String {
        if (error is ApiClient.ApiException) {
            return when (error.httpCode) {
                409 -> getString(R.string.account_error_name_taken)
                401 -> getString(R.string.account_error_invalid_credentials)
                400 -> getString(R.string.account_error_invalid_input)
                else -> when (error.kind) {
                    ApiClient.ErrorKind.NETWORK -> getString(R.string.error_unreachable)
                    ApiClient.ErrorKind.HTTP_ERROR -> getString(R.string.error_server_status, error.httpCode ?: 0)
                    ApiClient.ErrorKind.PARSE_ERROR -> getString(R.string.error_invalid_response)
                }
            }
        }
        return getString(R.string.error_invalid_response)
    }

    private fun goToHome() {
        startActivity(Intent(this, HomeActivity::class.java))
        finish()
    }

    private fun showError(message: String) {
        accountErrorText.text = message
        accountErrorText.visibility = View.VISIBLE
    }
}

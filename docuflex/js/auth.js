// auth.js - login, registration, and 2-step verified password reset via backend API

function setFieldError(input, message) {
    var errorBox = document.getElementById(input.id + '-error');
    if (errorBox) errorBox.textContent = message;
    input.classList.toggle('invalid', message !== '');
    input.setAttribute('aria-invalid', message !== '');
}

function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function checkRequired(input, label) {
    if (input.value.trim() === '') {
        setFieldError(input, label + ' is required.');
        return false;
    }
    setFieldError(input, '');
    return true;
}

function checkEmail(input) {
    if (!checkRequired(input, 'Email')) return false;
    if (!isValidEmail(input.value.trim())) {
        setFieldError(input, 'Enter a valid email like name@example.com.');
        return false;
    }
    return true;
}

function checkPassword(input) {
    if (!checkRequired(input, 'Password')) return false;
    if (input.value.length < 8) {
        setFieldError(input, 'Password must be at least 8 characters.');
        return false;
    }
    return true;
}

function showFormMessage(id, text, type) {
    var box = document.getElementById(id);
    if (!box) return;
    box.className = 'alert alert-' + type;
    box.textContent = text;
    box.hidden = false;
}

function hideFormMessage(id) {
    var box = document.getElementById(id);
    if (box) box.hidden = true;
}

document.addEventListener('DOMContentLoaded', function() {
    if (getAuthToken() && getStoredUser()) {
        window.location.href = 'dashboard.html';
        return;
    }

    var group = document.querySelector('[data-tabs]');
    document.querySelectorAll('[data-switch]').forEach(function(link) {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            switchTab(group, link.dataset.switch);
        });
    });

    document.querySelectorAll('.toggle-pw').forEach(function(button) {
        button.addEventListener('click', function() {
            var input = document.getElementById(button.dataset.target);
            if (!input) return;
            var showing = input.type === 'text';
            input.type = showing ? 'password' : 'text';
            button.innerHTML = '<i class="bi ' + (showing ? 'bi-eye' : 'bi-eye-slash') + '"></i>';
            button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        });
    });

    // Verified 2-step password reset modal
    var step1 = document.getElementById('forgot-step-1');
    var step2 = document.getElementById('forgot-step-2');
    var resetEmailInput = document.getElementById('reset-email');
    var resetCodeInput = document.getElementById('reset-code');
    var resetPassInput = document.getElementById('reset-password');
    var resetConfirmInput = document.getElementById('reset-confirm');
    var activeResetEmail = '';

    document.getElementById('forgot-link').addEventListener('click', function(e) {
        e.preventDefault();
        hideFormMessage('forgot-message');
        step1.hidden = false;
        step2.hidden = true;
        var loginEmail = (document.getElementById('login-email').value || '').trim();
        if (loginEmail) resetEmailInput.value = loginEmail;
        openModal('forgot-modal');
    });

    document.getElementById('reset-back-link').addEventListener('click', function(e) {
        e.preventDefault();
        hideFormMessage('forgot-message');
        step1.hidden = false;
        step2.hidden = true;
    });

    step1.addEventListener('submit', async function(e) {
        e.preventDefault();
        hideFormMessage('forgot-message');
        if (!checkEmail(resetEmailInput)) return;

        var btn = document.getElementById('send-code-btn');
        btn.disabled = true;
        try {
            activeResetEmail = resetEmailInput.value.trim().toLowerCase();
            var data = await apiFetch('/api/auth/forgot-password', {
                method: 'POST',
                body: JSON.stringify({ email: activeResetEmail })
            });
            showFormMessage('forgot-message', data.message, 'success');
            step1.hidden = true;
            step2.hidden = false;
            resetCodeInput.value = '';
            resetPassInput.value = '';
            resetConfirmInput.value = '';
        } catch (err) {
            showFormMessage('forgot-message', err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    step2.addEventListener('submit', async function(e) {
        e.preventDefault();
        hideFormMessage('forgot-message');
        var code = resetCodeInput.value.trim();
        var codeOk = /^\d{6}$/.test(code);
        setFieldError(resetCodeInput, codeOk ? '' : 'Enter the 6-digit verification code.');
        var passOk = checkPassword(resetPassInput);
        var confirmOk = checkRequired(resetConfirmInput, 'Confirm password');
        if (confirmOk && resetConfirmInput.value !== resetPassInput.value) {
            setFieldError(resetConfirmInput, 'Passwords do not match.');
            confirmOk = false;
        }
        if (!(codeOk && passOk && confirmOk)) return;

        var btn = document.getElementById('reset-submit-btn');
        btn.disabled = true;
        try {
            var data = await apiFetch('/api/auth/reset-password', {
                method: 'POST',
                body: JSON.stringify({
                    email: activeResetEmail,
                    code: code,
                    newPassword: resetPassInput.value
                })
            });
            closeModal('forgot-modal');
            document.getElementById('login-email').value = activeResetEmail;
            showToast(data.message, 'success');
            showFormMessage('login-message', data.message, 'success');
        } catch (err) {
            showFormMessage('forgot-message', err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    // Login
    document.getElementById('login-form').addEventListener('submit', async function(e) {
        e.preventDefault();
        var emailInput = document.getElementById('login-email');
        var passInput = document.getElementById('login-password');
        if (!checkEmail(emailInput) || !checkRequired(passInput, 'Password')) {
            showFormMessage('login-message', 'Please fix the errors below.', 'error');
            return;
        }

        var submitBtn = this.querySelector('button[type="submit"], button:not([type])');
        if (submitBtn) submitBtn.disabled = true;
        try {
            var data = await apiFetch('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({
                    email: emailInput.value.trim().toLowerCase(),
                    password: passInput.value
                })
            });
            setAuthSession(data.token, data.user);
            showToast('Welcome back, ' + data.user.name + '!', 'success');
            showFormMessage('login-message', 'Login successful! Redirecting...', 'success');
            setTimeout(function() {
                window.location.href = data.user.role === 'admin' ? 'admin.html' : 'dashboard.html';
            }, 600);
        } catch (err) {
            showFormMessage('login-message', err.message, 'error');
            showToast(err.message, 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    // Register (Step 1: send OTP, Step 2: verify OTP & create account)
    var registerForm = document.getElementById('register-form');
    var verifySignupForm = document.getElementById('verify-signup-form');
    var signupCodeInput = document.getElementById('signup-code');
    var pendingSignupEmail = '';

    document.getElementById('signup-back-link').addEventListener('click', function(e) {
        e.preventDefault();
        hideFormMessage('register-message');
        verifySignupForm.hidden = true;
        registerForm.hidden = false;
    });

    registerForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var nameInput = document.getElementById('reg-name');
        var emailInput = document.getElementById('reg-email');
        var passInput = document.getElementById('reg-password');
        var confirmInput = document.getElementById('reg-confirm');
        var termsInput = document.getElementById('reg-terms');

        var nameOk = checkRequired(nameInput, 'Full name');
        var emailOk = checkEmail(emailInput);
        var passOk = checkPassword(passInput);
        var confirmOk = checkRequired(confirmInput, 'Confirm password');
        if (confirmOk && confirmInput.value !== passInput.value) {
            setFieldError(confirmInput, 'Passwords do not match.');
            confirmOk = false;
        }
        var termsOk = termsInput.checked;
        document.getElementById('reg-terms-error').textContent = termsOk ? '' : 'You must agree to the terms.';

        if (!(nameOk && emailOk && passOk && confirmOk && termsOk)) {
            showFormMessage('register-message', 'Please fix the errors below.', 'error');
            return;
        }

        var submitBtn = this.querySelector('button[type="submit"], button:not([type])');
        if (submitBtn) submitBtn.disabled = true;
        try {
            pendingSignupEmail = emailInput.value.trim().toLowerCase();
            var data = await apiFetch('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({
                    name: nameInput.value.trim(),
                    email: pendingSignupEmail,
                    password: passInput.value
                })
            });
            showFormMessage('register-message', data.message, 'success');
            registerForm.hidden = true;
            verifySignupForm.hidden = false;
            signupCodeInput.value = '';
        } catch (err) {
            showFormMessage('register-message', err.message, 'error');
            showToast(err.message, 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });

    verifySignupForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        hideFormMessage('register-message');
        var code = signupCodeInput.value.trim();
        if (!/^\d{6}$/.test(code)) {
            setFieldError(signupCodeInput, 'Enter the 6-digit verification code.');
            return;
        }
        setFieldError(signupCodeInput, '');

        var submitBtn = this.querySelector('button[type="submit"], button:not([type])');
        if (submitBtn) submitBtn.disabled = true;
        try {
            var data = await apiFetch('/api/auth/verify-signup', {
                method: 'POST',
                body: JSON.stringify({ email: pendingSignupEmail, code: code })
            });
            setAuthSession(data.token, data.user);
            showToast('Account created successfully!', 'success');
            showFormMessage('register-message', 'Account verified! Redirecting to your dashboard...', 'success');
            setTimeout(function() {
                window.location.href = 'dashboard.html';
            }, 600);
        } catch (err) {
            showFormMessage('register-message', err.message, 'error');
            showToast(err.message, 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });
});

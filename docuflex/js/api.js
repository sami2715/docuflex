// api.js - shared API fetch wrapper and JWT session helpers

function getAuthToken() {
    return localStorage.getItem('docuflex_token') || '';
}

function getStoredUser() {
    try {
        var raw = localStorage.getItem('docuflex_current_user');
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
}

function setAuthSession(token, user) {
    if (token) localStorage.setItem('docuflex_token', token);
    if (user) localStorage.setItem('docuflex_current_user', JSON.stringify(user));
}

function clearAuthSession() {
    localStorage.removeItem('docuflex_token');
    localStorage.removeItem('docuflex_current_user');
}

function getApiBase() {
    var proto = window.location.protocol;
    var host = window.location.hostname;
    var port = window.location.port;

    if ((host === 'localhost' || host === '127.0.0.1') && port && port !== '3000') {
        return proto + '//' + host + ':3000';
    }
    return '';
}

async function apiFetch(path, options) {
    if (window.location.protocol === 'file:') {
        throw new Error('Please open DocuFlex via http://localhost:3000 instead of opening the HTML file directly.');
    }

    var opts = options || {};
    var headers = Object.assign({
        'Content-Type': 'application/json'
    }, opts.headers || {});

    var token = getAuthToken();
    if (token) {
        headers.Authorization = 'Bearer ' + token;
    }

    var res;
    try {
        res = await fetch(getApiBase() + path, Object.assign({}, opts, {
            headers: headers
        }));
    } catch (networkErr) {
        throw new Error('Unable to reach the DocuFlex server. Please make sure the server is running (npm start) and open http://localhost:3000.');
    }

    var data = {};
    try {
        data = await res.json();
    } catch (e) {}

    if (!res.ok) {
        if (res.status === 401 && token) {
            clearAuthSession();
        }
        var err = new Error(data.error || 'Request failed (' + res.status + ')');
        err.status = res.status;
        throw err;
    }

    return data;
}

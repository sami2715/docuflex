// dashboard.js - real-time user profile, favourites, stats, and file operation history

var currentUser = null;

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function applyUserUI(user, stats) {
    currentUser = user;
    setAuthSession(getAuthToken(), user);

    var firstName = (user.name || 'User').split(' ')[0];
    var greeting = document.getElementById('greeting');
    if (greeting) greeting.textContent = 'Hello, ' + firstName;

    var sub = document.getElementById('account-subtitle');
    if (sub) sub.textContent = user.email + (user.role === 'admin' ? ' (Admin)' : '');

    var adminNav = document.getElementById('nav-admin-link');
    if (adminNav) adminNav.hidden = user.role !== 'admin';

    var avatar = document.querySelector('.avatar');
    if (avatar && user.name) {
        var initials = user.name.split(' ').map(function(w) {
            return w[0];
        }).join('').toUpperCase().slice(0, 2);
        avatar.textContent = initials || 'DF';
    }

    var nameInput = document.getElementById('set-name');
    var emailInput = document.getElementById('set-email');
    if (nameInput) nameInput.value = user.name || '';
    if (emailInput) emailInput.value = user.email || '';

    if (stats) {
        var totalEl = document.getElementById('stat-total-files');
        if (totalEl) totalEl.textContent = stats.totalFiles;

        var weekEl = document.getElementById('stat-week-files');
        if (weekEl) weekEl.textContent = stats.weekFiles + ' this week';

        var storageEl = document.getElementById('stat-storage');
        if (storageEl) storageEl.textContent = formatBytes(stats.storageUsedBytes);
    }

    renderFavourites(user.favourites || []);
}

function renderFavourites(favouriteNames) {
    var grid = document.getElementById('fav-grid');
    var list = TOOLS.filter(function(t) {
        return favouriteNames.indexOf(t.name) !== -1;
    });
    renderToolCards(grid, list);
    document.getElementById('fav-empty').hidden = list.length > 0;
    document.getElementById('stat-fav').textContent = list.length;
}

function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function() {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 1000);
    showToast('Download started: ' + filename, 'success');
}

function renderHistoryRows(history) {
    var body = document.getElementById('history-body');
    body.innerHTML = '';

    history.forEach(function(row) {
        var badge = row.status === 'Success'
            ? '<span class="badge badge-success"><i class="bi bi-check-circle"></i> Success</span>'
            : '<span class="badge badge-error"><i class="bi bi-x-circle"></i> Failed</span>';

        var tr = document.createElement('tr');
        tr.innerHTML = '<td></td><td>' + escapeHtml(row.operation) + '</td><td>' + escapeHtml(row.date) + '</td><td>' + badge + '</td><td></td>';
        tr.firstChild.textContent = row.file;

        var button = document.createElement('button');
        button.className = 'btn btn-light btn-sm';
        button.innerHTML = '<i class="bi bi-download"></i> Summary';
        button.disabled = row.status === 'Failed';
        button.addEventListener('click', function() {
            var content = 'DocuFlex Processed Document\nFile: ' + row.file + '\nOutput: ' + (row.downloadName || row.file) + '\nOperation: ' + row.operation + '\nDate: ' + row.date + '\nStatus: ' + row.status;
            var blob = new Blob([content], { type: 'text/plain' });
            triggerBlobDownload(blob, (row.downloadName || row.file.replace(/\.[^/.]+$/, '')) + '-receipt.txt');
        });

        tr.lastChild.appendChild(button);
        body.appendChild(tr);
    });

    document.getElementById('history-empty').hidden = history.length > 0;
}

async function loadHistory() {
    var search = (document.getElementById('history-search').value || '').trim();
    var status = document.getElementById('history-status').value;
    var qs = '?search=' + encodeURIComponent(search) + '&status=' + encodeURIComponent(status);
    var data = await apiFetch('/api/history' + qs);
    renderHistoryRows(data.history || []);
}

async function refreshDashboard() {
    var meData = await apiFetch('/api/me');
    applyUserUI(meData.user, meData.stats);
    await loadHistory();
}

document.addEventListener('DOMContentLoaded', async function() {
    if (!getAuthToken()) {
        window.location.href = 'auth.html';
        return;
    }

    var menuBtn = document.getElementById('menu-btn');
    if (menuBtn) {
        menuBtn.addEventListener('click', function() {
            document.getElementById('sidebar').classList.toggle('open');
        });
    }

    var logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function() {
            clearAuthSession();
            showToast('Logged out successfully.', 'info');
            setTimeout(function() {
                window.location.href = 'index.html';
            }, 500);
        });
    }

    try {
        await refreshDashboard();
    } catch (err) {
        showToast(err.message, 'error');
        if (err.status === 401 || err.status === 403) {
            clearAuthSession();
            setTimeout(function() {
                window.location.href = 'auth.html';
            }, 800);
        }
        return;
    }

    var searchTimer = null;
    document.getElementById('history-search').addEventListener('input', function() {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function() {
            loadHistory().catch(function(err) {
                showToast(err.message, 'error');
            });
        }, 200);
    });

    document.getElementById('history-status').addEventListener('change', function() {
        loadHistory().catch(function(err) {
            showToast(err.message, 'error');
        });
    });

    document.getElementById('clear-history').addEventListener('click', async function() {
        if (!confirm('Clear all processing history?')) return;
        try {
            await apiFetch('/api/history', { method: 'DELETE' });
            await refreshDashboard();
            showToast('Document history cleared.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    document.getElementById('clear-favs').addEventListener('click', async function() {
        try {
            var data = await apiFetch('/api/me', {
                method: 'PATCH',
                body: JSON.stringify({ favourites: [] })
            });
            applyUserUI(data.user);
            showToast('Favourites cleared.', 'info');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    document.getElementById('settings-form').addEventListener('submit', async function(e) {
        e.preventDefault();
        var newName = (document.getElementById('set-name').value || '').trim();
        var currentPassword = document.getElementById('set-current-pw').value;
        var newPassword = document.getElementById('set-new-pw').value;

        document.getElementById('set-name-error').textContent = '';
        document.getElementById('set-pw-error').textContent = '';

        if (newName === '') {
            document.getElementById('set-name-error').textContent = 'Name is required.';
            return;
        }
        if (newPassword && newPassword.length < 8) {
            document.getElementById('set-pw-error').textContent = 'New password must be at least 8 characters.';
            return;
        }

        try {
            var payload = { name: newName };
            if (newPassword) {
                payload.currentPassword = currentPassword;
                payload.newPassword = newPassword;
            }
            var data = await apiFetch('/api/me', {
                method: 'PATCH',
                body: JSON.stringify(payload)
            });
            document.getElementById('set-current-pw').value = '';
            document.getElementById('set-new-pw').value = '';
            applyUserUI(data.user);
            closeModal('settings-modal');
            showToast('Profile settings saved successfully.', 'success');
        } catch (err) {
            document.getElementById('set-pw-error').textContent = err.message;
            showToast(err.message, 'error');
        }
    });
});

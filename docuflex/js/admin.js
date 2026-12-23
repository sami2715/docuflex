// admin.js - administration console powered by MongoDB backend API

var cachedActivity = [];

function renderUsersTable(users) {
    var body = document.getElementById('users-body');
    body.innerHTML = '';

    users.forEach(function(user) {
        var tr = document.createElement('tr');
        var isSuspended = user.status === 'Suspended';
        var badge = isSuspended
            ? '<span class="badge badge-error"><i class="bi bi-x-circle"></i> Suspended</span>'
            : '<span class="badge badge-success"><i class="bi bi-check-circle"></i> Active</span>';

        tr.innerHTML = '<td>' + escapeHtml(user.name) + (user.role === 'admin' ? ' <span class="badge">Admin</span>' : '') + '</td>' +
            '<td>' + escapeHtml(user.email) + '</td>' +
            '<td>' + badge + '</td>' +
            '<td>' + escapeHtml(user.date || '') + '</td>';

        var actionTd = document.createElement('td');
        var toggleBtn = document.createElement('button');
        toggleBtn.className = 'btn btn-light btn-sm';
        toggleBtn.style.marginRight = '6px';
        toggleBtn.innerHTML = isSuspended ? '<i class="bi bi-check-lg"></i> Activate' : '<i class="bi bi-pause"></i> Suspend';
        toggleBtn.addEventListener('click', async function() {
            try {
                var res = await apiFetch('/api/admin/users/' + encodeURIComponent(user.id) + '/status', {
                    method: 'PATCH',
                    body: JSON.stringify({ status: isSuspended ? 'Active' : 'Suspended' })
                });
                showToast('User ' + res.user.name + ' status updated to ' + res.user.status, 'success');
                await loadUsers();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });

        var delBtn = document.createElement('button');
        delBtn.className = 'btn btn-danger btn-sm';
        delBtn.innerHTML = '<i class="bi bi-trash"></i>';
        delBtn.title = 'Delete user';
        delBtn.addEventListener('click', async function() {
            if (!confirm('Delete user ' + user.name + '?')) return;
            try {
                await apiFetch('/api/admin/users/' + encodeURIComponent(user.id), { method: 'DELETE' });
                showToast('User removed.', 'info');
                await Promise.all([loadUsers(), loadOverview()]);
            } catch (err) {
                showToast(err.message, 'error');
            }
        });

        actionTd.appendChild(toggleBtn);
        actionTd.appendChild(delBtn);
        tr.appendChild(actionTd);
        body.appendChild(tr);
    });

    var empty = document.getElementById('users-empty');
    if (empty) empty.hidden = users.length > 0;
}

function fillTable(bodyId, rows) {
    var body = document.getElementById(bodyId);
    body.innerHTML = '';
    rows.forEach(function(cells) {
        var tr = document.createElement('tr');
        cells.forEach(function(c) {
            var td = document.createElement('td');
            if (c === 'Success' || c === 'Active') {
                td.innerHTML = '<span class="badge badge-success"><i class="bi bi-check-circle"></i> ' + escapeHtml(c) + '</span>';
            } else if (c === 'Failed' || c === 'Suspended') {
                td.innerHTML = '<span class="badge badge-error"><i class="bi bi-x-circle"></i> ' + escapeHtml(c) + '</span>';
            } else {
                td.textContent = c;
            }
            tr.appendChild(td);
        });
        body.appendChild(tr);
    });
}

function drawChart(chart, stats) {
    var values = chart.values || [];
    var labels = chart.labels || [];
    var max = Math.max.apply(null, values.concat([1]));
    var wrap = document.getElementById('chart');
    wrap.innerHTML = '';
    values.forEach(function(value, i) {
        var col = document.createElement('div');
        col.className = 'bar-col';
        var height = value === 0 ? 4 : Math.max(8, Math.round(value / max * 150));
        col.innerHTML = '<span>' + value + '</span><div class="bar" style="height:' + height + 'px"></div><span>' + escapeHtml(labels[i] || '') + '</span>';
        wrap.appendChild(col);
    });
    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-ok').textContent = stats.ok;
    document.getElementById('stat-fail').textContent = stats.fail;
}

async function loadOverview() {
    var range = document.getElementById('range').value || '7';
    var data = await apiFetch('/api/admin/overview?range=' + encodeURIComponent(range));

    var usersStat = document.getElementById('stat-users');
    if (usersStat) usersStat.textContent = data.totalUsers;

    drawChart(data.chart, data.stats);

    cachedActivity = (data.recentActivity || []).map(function(a) {
        return [a.user, a.operation, a.time, a.status];
    });
    renderActivity();

    var errorRows = (data.errors || []).map(function(e) {
        return [e.time, e.operation, e.message, e.code];
    });
    fillTable('errors-body', errorRows);
}

function renderActivity() {
    var wanted = document.getElementById('activity-filter').value;
    var rows = cachedActivity.filter(function(r) {
        return wanted === 'All' || r[3] === wanted;
    });
    fillTable('activity-body', rows);
}

async function loadUsers() {
    var search = (document.getElementById('user-search').value || '').trim();
    var data = await apiFetch('/api/admin/users?search=' + encodeURIComponent(search));
    renderUsersTable(data.users || []);
}

document.addEventListener('DOMContentLoaded', async function() {
    var user = getStoredUser();
    if (!getAuthToken() || !user) {
        window.location.href = 'auth.html';
        return;
    }
    if (user.role !== 'admin') {
        showToast('Admin access required.', 'error');
        setTimeout(function() {
            window.location.href = 'dashboard.html';
        }, 700);
        return;
    }

    var menuBtn = document.getElementById('menu-btn');
    if (menuBtn) {
        menuBtn.addEventListener('click', function() {
            document.getElementById('sidebar').classList.toggle('open');
        });
    }

    try {
        await Promise.all([loadOverview(), loadUsers()]);
    } catch (err) {
        showToast(err.message, 'error');
        if (err.status === 401 || err.status === 403) {
            setTimeout(function() {
                window.location.href = 'auth.html';
            }, 800);
        }
        return;
    }

    document.getElementById('range').addEventListener('change', function() {
        loadOverview().catch(function(err) {
            showToast(err.message, 'error');
        });
    });

    var userTimer = null;
    document.getElementById('user-search').addEventListener('input', function() {
        clearTimeout(userTimer);
        userTimer = setTimeout(function() {
            loadUsers().catch(function(err) {
                showToast(err.message, 'error');
            });
        }, 200);
    });

    document.getElementById('activity-filter').addEventListener('change', renderActivity);
});

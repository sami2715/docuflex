// main.js - shared behaviour on every page: menu, dropdown, toast, tabs, accordion, modal

// Make text safe before putting it into HTML
function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Show a small message in the corner. type: 'info', 'success' or 'error'
function showToast(message, type) {
    var area = document.getElementById('toast-area');
    var toast = document.createElement('div');
    var icon = type === 'success' ? 'bi-check-circle-fill' : type === 'error' ? 'bi-x-circle-fill' : 'bi-info-circle-fill';
    toast.className = 'toast ' + (type || 'info');
    toast.setAttribute('role', 'status');
    toast.innerHTML = '<i class="bi ' + icon + '"></i><span>' + escapeHtml(message) + '</span>';
    area.appendChild(toast);
    setTimeout(function() {
        toast.remove();
    }, 4000);
}

// Switch to one tab inside a [data-tabs] group
function switchTab(group, name) {
    var buttons = group.querySelectorAll('.tab-btn');
    var panels = group.querySelectorAll('.tab-panel');
    var found = false;
    buttons.forEach(function(b) {
        if (b.dataset.tab === name) found = true;
    });
    if (!found) return;
    buttons.forEach(function(b) {
        var active = b.dataset.tab === name;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active);
    });
    panels.forEach(function(p) {
        p.hidden = p.dataset.panel !== name;
    });
    document.dispatchEvent(new CustomEvent('tabchange', {
        detail: name
    }));
}

function openModal(id) {
    document.getElementById(id).classList.add('open');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('open');
}

// Text for the footer information modal
var infoTexts = {
    about: ['About DocuFlex', 'DocuFlex is an all-in-one document workspace for compressing, merging, splitting, editing, converting, and extracting text from your files quickly and reliably.'],
    contact: ['Contact', 'Questions about your account or our document tools? Reach out to our support team for assistance.'],
    privacy: ['Privacy Policy', 'Your documents are processed privately in your browser and are never uploaded to our servers. Only your account details and processing history metadata are stored to keep your workspace synced.'],
    terms: ['Terms of Service', 'Use DocuFlex responsibly for lawful document editing, compression, and conversion tasks.']
};

document.addEventListener('DOMContentLoaded', function() {
    // Mobile hamburger menu
    var navToggle = document.getElementById('nav-toggle');
    var navLinks = document.getElementById('nav-links');
    if (navToggle) {
        navToggle.addEventListener('click', function() {
            var open = navLinks.classList.toggle('open');
            navToggle.setAttribute('aria-expanded', open);
        });
    }

    // Update auth navigation state
    try {
        var user = typeof getStoredUser === 'function' ? getStoredUser() : null;
        var hasToken = typeof getAuthToken === 'function' ? !!getAuthToken() : false;
        if (user && hasToken) {
            var nav = document.getElementById('nav-links');
            if (nav) {
                var loginLink = nav.querySelector('a[href="auth.html"]');
                var registerLink = nav.querySelector('a[href="auth.html#register"]');
                if (loginLink && registerLink) {
                    loginLink.href = 'dashboard.html';
                    loginLink.innerHTML = '<i class="bi bi-speedometer2"></i> Dashboard (' + escapeHtml((user.name || 'User').split(' ')[0]) + ')';
                    if (user.role === 'admin') {
                        var adminLink = document.createElement('a');
                        adminLink.href = 'admin.html';
                        adminLink.innerHTML = '<i class="bi bi-shield-lock"></i> Admin';
                        nav.insertBefore(adminLink, registerLink);
                    }
                    registerLink.href = '#';
                    registerLink.className = 'btn btn-light btn-sm';
                    registerLink.innerHTML = '<i class="bi bi-box-arrow-right"></i> Logout';
                    registerLink.addEventListener('click', function(e) {
                        e.preventDefault();
                        if (typeof clearAuthSession === 'function') clearAuthSession();
                        showToast('Logged out successfully.', 'info');
                        setTimeout(function() {
                            window.location.href = 'index.html';
                        }, 600);
                    });
                }
            }
        }
    } catch (err) {}
    // Tools dropdown
    var dropdown = document.querySelector('.dropdown');
    if (dropdown) {
        document.getElementById('tools-toggle').addEventListener('click', function(e) {
            var open = dropdown.classList.toggle('open');
            e.currentTarget.setAttribute('aria-expanded', open);
        });
        document.addEventListener('click', function(e) {
            if (!dropdown.contains(e.target)) dropdown.classList.remove('open');
        });
    }
    // Tabs: click, and open the tab named in the URL (example: convert.html#word-pdf)
    document.querySelectorAll('[data-tabs]').forEach(function(group) {
        group.querySelectorAll('.tab-btn').forEach(function(b) {
            b.addEventListener('click', function() {
                switchTab(group, b.dataset.tab);
            });
        });
        var wanted = window.location.hash.replace('#', '');
        if (wanted) switchTab(group, wanted);
    });
    // FAQ accordion
    document.querySelectorAll('.faq-q').forEach(function(button) {
        button.addEventListener('click', function() {
            var item = button.parentElement;
            var answer = item.querySelector('.faq-a');
            var open = item.classList.toggle('open');
            button.setAttribute('aria-expanded', open);
            answer.style.maxHeight = open ? answer.scrollHeight + 'px' : '0';
        });
    });
    // Modals: open/close buttons, backdrop click and Escape key
    document.querySelectorAll('[data-modal-open]').forEach(function(b) {
        b.addEventListener('click', function() {
            openModal(b.dataset.modalOpen);
        });
    });
    document.querySelectorAll('[data-modal-close]').forEach(function(b) {
        b.addEventListener('click', function() {
            b.closest('.modal-backdrop').classList.remove('open');
        });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function(m) {
        m.addEventListener('click', function(e) {
            if (e.target === m) m.classList.remove('open');
        });
    });
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop.open').forEach(function(m) {
            m.classList.remove('open');
        });
    });
    // Footer info links (About, Contact, Privacy, Terms)
    document.querySelectorAll('[data-info]').forEach(function(b) {
        b.addEventListener('click', function() {
            var text = infoTexts[b.dataset.info];
            document.getElementById('info-title').textContent = text[0];
            document.getElementById('info-text').textContent = text[1];
            openModal('info-modal');
        });
    });
});

// ===== Polish layer: scroll effects, counters, spotlight, confetti =====
function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var colors = ['#6C4CF1', '#4338CA', '#25BFA0', '#F59E0B', '#EC4899', '#3B82F6'];
    for (var i = 0; i < 70; i++) {
        var piece = document.createElement('span');
        var size = 6 + Math.random() * 8;
        piece.style.cssText = 'position:fixed;z-index:400;pointer-events:none;top:-12px;left:' + Math.random() * 100 + 'vw;width:' + size + 'px;height:' + size * 0.6 +
            'px;background:' + colors[i % colors.length] + ';border-radius:2px;opacity:1;transition:transform ' + (1.6 + Math.random() * 1.4) + 's ease-in,opacity 2.6s';
        document.body.appendChild(piece);
        (function(p) {
            setTimeout(function() {
                p.style.transform = 'translate(' + (Math.random() * 200 - 100) + 'px,' + (window.innerHeight + 40) + 'px) rotate(' + Math.random() * 720 + 'deg)';
                p.style.opacity = '0';
            }, 30);
            setTimeout(function() {
                p.remove();
            }, 3200);
        })(piece);
    }
}

// Count a number up from 0 when it scrolls into view
function animateCount(el) {
    var target = Number(el.dataset.count);
    var step = 0;
    var timer = setInterval(function() {
        step++;
        el.textContent = Math.round(target * step / 30);
        if (step >= 30) clearInterval(timer);
    }, 35);
}

document.addEventListener('DOMContentLoaded', function() {
    // Scroll progress bar, header shadow, back-to-top button
    var bar = document.createElement('div');
    bar.id = 'scroll-bar';
    document.body.appendChild(bar);
    var topButton = document.createElement('button');
    topButton.id = 'to-top';
    topButton.setAttribute('aria-label', 'Back to top');
    topButton.innerHTML = '<i class="bi bi-arrow-up"></i>';
    topButton.addEventListener('click', function() {
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
    });
    document.body.appendChild(topButton);
    var header = document.querySelector('.site-header');
    window.addEventListener('scroll', function() {
        var max = document.documentElement.scrollHeight - window.innerHeight;
        bar.style.width = (max > 0 ? window.scrollY / max * 100 : 0) + '%';
        topButton.classList.toggle('show', window.scrollY > 500);
        if (header) header.classList.toggle('scrolled', window.scrollY > 10);
    });

    // Reveal sections as they scroll into view, and run counters
    var revealItems = document.querySelectorAll('.section-title, .step, .benefit-grid .card, .faq-item, .cta, .cat-pill, .stat-card, .panel');
    revealItems.forEach(function(el, i) {
        el.classList.add('reveal');
        el.style.transitionDelay = (i % 4) * 80 + 'ms';
    });
    var observer = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('in');
            entry.target.querySelectorAll('[data-count]').forEach(animateCount);
            observer.unobserve(entry.target);
        });
    }, {
        threshold: 0.15
    });
    revealItems.forEach(function(el) {
        observer.observe(el);
    });
    var strip = document.querySelector('.stats-strip');
    if (strip) observer.observe(strip);

    // Cursor spotlight on cards
    document.addEventListener('mousemove', function(e) {
        var card = e.target.closest ? e.target.closest('.tool-card') : null;
        if (!card) return;
        var box = card.getBoundingClientRect();
        card.style.setProperty('--mx', e.clientX - box.left + 'px');
        card.style.setProperty('--my', e.clientY - box.top + 'px');
    });

    // Hero illustration follows the mouse a little
    var hero = document.querySelector('.hero');
    var stack = document.querySelector('.hero .doc-stack');
    if (hero && stack) {
        hero.addEventListener('mousemove', function(e) {
            var x = (e.clientX / window.innerWidth - 0.5) * 14;
            var y = (e.clientY / window.innerHeight - 0.5) * -14;
            stack.style.transform = 'perspective(800px) rotateY(' + x + 'deg) rotateX(' + y + 'deg)';
        });
        hero.addEventListener('mouseleave', function() {
            stack.style.transform = '';
        });
    }
});

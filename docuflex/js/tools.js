// tools.js - list of tools, tool cards, homepage search, tools directory filtering

var TOOLS = [{
    name: 'Compress PDF',
    desc: 'Reduce PDF file size.',
    icon: 'bi-file-zip',
    category: 'Compress',
    url: 'compress-pdf.html',
    popular: true
}, {
    name: 'Merge PDF',
    desc: 'Combine several PDFs into one.',
    icon: 'bi-union',
    category: 'Organize',
    url: 'merge-pdf.html',
    popular: true
}, {
    name: 'Split PDF',
    desc: 'Split a PDF by page ranges.',
    icon: 'bi-scissors',
    category: 'Organize',
    url: 'split-pdf.html',
    popular: true
}, {
    name: 'Rotate PDF',
    desc: 'Rotate pages left or right.',
    icon: 'bi-arrow-clockwise',
    category: 'Organize',
    url: 'organize-pdf.html#rotate'
}, {
    name: 'Organize PDF',
    desc: 'Reorder, rotate and delete pages.',
    icon: 'bi-grid-3x3-gap',
    category: 'Organize',
    url: 'organize-pdf.html',
    popular: true
}, {
    name: 'Add Page Numbers',
    desc: 'Number every page of a PDF.',
    icon: 'bi-123',
    category: 'Edit',
    url: 'edit-pdf.html#numbers'
}, {
    name: 'Add Watermark',
    desc: 'Stamp text or an image on pages.',
    icon: 'bi-droplet-half',
    category: 'Edit',
    url: 'edit-pdf.html#text'
}, {
    name: 'PDF to JPG',
    desc: 'Turn PDF pages into JPG images.',
    icon: 'bi-file-earmark-image',
    category: 'Convert',
    url: 'convert.html#pdf-jpg',
    popular: true
}, {
    name: 'JPG to PDF',
    desc: 'Put JPG images into a PDF.',
    icon: 'bi-images',
    category: 'Convert',
    url: 'convert.html#jpg-pdf',
    popular: true
}, {
    name: 'Word to PDF',
    desc: 'Convert DOC or DOCX to PDF.',
    icon: 'bi-file-earmark-word',
    category: 'Convert',
    url: 'convert.html#word-pdf'
}, {
    name: 'PDF to Word',
    desc: 'Convert a PDF into a DOCX file.',
    icon: 'bi-file-earmark-word-fill',
    category: 'Convert',
    url: 'convert.html#pdf-word'
}, {
    name: 'Extract Text from PDF',
    desc: 'Read the text inside a PDF.',
    icon: 'bi-file-text',
    category: 'Extract Text',
    url: 'extract-text.html'
}, {
    name: 'Download Text as TXT',
    desc: 'Save extracted text as a .txt file.',
    icon: 'bi-filetype-txt',
    category: 'Extract Text',
    url: 'extract-text.html#download'
}];

// Build the HTML for one tool card
function createToolCard(tool) {
    var link = document.createElement('a');
    link.className = 'tool-card';
    link.href = tool.url;
    link.dataset.cat = tool.category;
    link.innerHTML = '<div class="tool-icon"><i class="bi ' + tool.icon + '"></i></div><h3>' + tool.name +
        '</h3><p>' + tool.desc + '</p><span class="badge">' + tool.category + '</span>';
    return link;
}

// Show a list of tools inside a container
function renderToolCards(container, list) {
    container.innerHTML = '';
    list.forEach(function(tool) {
        container.appendChild(createToolCard(tool));
    });
}

// Return tools whose name, description or category contains the search text
function findTools(searchText, category) {
    var text = searchText.trim().toLowerCase();
    return TOOLS.filter(function(tool) {
        var matchesText = (tool.name + ' ' + tool.desc + ' ' + tool.category).toLowerCase().indexOf(text) !== -1;
        var matchesCategory = !category || category === 'All' || tool.category === category;
        return matchesText && matchesCategory;
    });
}

function initTools() {
    // Homepage: popular tools
    var popularGrid = document.getElementById('popular-grid');
    if (popularGrid) renderToolCards(popularGrid, TOOLS.filter(function(t) {
        return t.popular;
    }));

    // Homepage: search with suggestions
    var heroSearch = document.getElementById('hero-search');
    if (heroSearch) {
        var box = document.getElementById('suggestions');
        heroSearch.addEventListener('input', function() {
            var matches = heroSearch.value.trim() ? findTools(heroSearch.value).slice(0, 5) : [];
            box.innerHTML = '';
            box.hidden = false;
            if (heroSearch.value.trim() && matches.length === 0) {
                box.innerHTML = '<p class="muted" style="padding:10px 12px;margin:0">No tool found.</p>';
            }
            matches.forEach(function(tool) {
                var item = document.createElement('a');
                item.href = tool.url;
                item.innerHTML = '<i class="bi ' + tool.icon + '"></i> ' + tool.name;
                box.appendChild(item);
            });
            if (!heroSearch.value.trim()) box.hidden = true;
        });
        heroSearch.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                var matches = findTools(heroSearch.value);
                if (matches.length > 0) window.location.href = matches[0].url;
                else showToast('No tool matches your search.', 'error');
            }
        });
    }

    // Tools directory: search, category chips, sort
    var directory = document.getElementById('tools-grid');
    if (directory) {
        var searchInput = document.getElementById('tool-search');
        var sortSelect = document.getElementById('tool-sort');
        var empty = document.getElementById('tools-empty');
        var currentCategory = decodeURIComponent(window.location.hash.replace('#', '')) || 'All';

        function filterTools() {
            var list = findTools(searchInput.value, currentCategory);
            if (sortSelect.value === 'az') list.sort(function(a, b) {
                return a.name.localeCompare(b.name);
            });
            renderToolCards(directory, list);
            empty.hidden = list.length > 0;
        }
        document.querySelectorAll('.chip[data-category]').forEach(function(chip) {
            chip.classList.toggle('active', chip.dataset.category === currentCategory);
            chip.addEventListener('click', function() {
                currentCategory = chip.dataset.category;
                document.querySelectorAll('.chip[data-category]').forEach(function(c) {
                    c.classList.toggle('active', c === chip);
                });
                filterTools();
            });
        });
        searchInput.addEventListener('input', filterTools);
        sortSelect.addEventListener('change', filterTools);
        document.getElementById('clear-search').addEventListener('click', function() {
            searchInput.value = '';
            currentCategory = 'All';
            document.querySelectorAll('.chip[data-category]').forEach(function(c) {
                c.classList.toggle('active', c.dataset.category === 'All');
            });
            filterTools();
        });
        filterTools();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTools);
} else {
    initTools();
}

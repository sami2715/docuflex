// file-upload.js - upload zones: picker, drag and drop, validation, file list
// selectedFiles stores the chosen files for each upload zone, using the zone id as key.
var selectedFiles = {};

// Allowed file types. Each "kind" lists extensions and a friendly name.
var fileKinds = {
    pdf: {
        ext: ['pdf'],
        name: 'PDF',
        accept: '.pdf',
        icon: 'bi-file-earmark-pdf-fill'
    },
    jpg: {
        ext: ['jpg', 'jpeg'],
        name: 'JPG',
        accept: '.jpg,.jpeg',
        icon: 'bi-file-earmark-image-fill'
    },
    png: {
        ext: ['png'],
        name: 'PNG',
        accept: '.png',
        icon: 'bi-file-earmark-image-fill'
    },
    image: {
        ext: ['jpg', 'jpeg', 'png'],
        name: 'JPG or PNG',
        accept: '.jpg,.jpeg,.png',
        icon: 'bi-file-earmark-image-fill'
    },
    word: {
        ext: ['doc', 'docx'],
        name: 'Word (DOC or DOCX)',
        accept: '.doc,.docx',
        icon: 'bi-file-earmark-word-fill'
    }
};

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

// Returns an error message, or an empty string when the file is fine
function validateFile(file, kind, maxMb) {
    var extension = file.name.split('.').pop().toLowerCase();
    if (fileKinds[kind].ext.indexOf(extension) === -1) {
        return '"' + file.name + '" is not allowed. Please choose a ' + fileKinds[kind].name + ' file.';
    }
    if (file.size === 0) return '"' + file.name + '" is empty.';
    if (file.size > maxMb * 1024 * 1024) {
        return '"' + file.name + '" is ' + formatFileSize(file.size) + '. The limit is ' + maxMb + ' MB.';
    }
    return '';
}

function showUploadError(zoneId, message) {
    var box = document.getElementById(zoneId + '-error');
    box.textContent = message;
    box.hidden = message === '';
}

// Called when the user picks files or drops them
function handleFileSelection(zoneId, fileList) {
    var zone = document.getElementById(zoneId);
    var kind = zone.dataset.kind;
    var multiple = zone.dataset.multiple === 'true';
    var maxMb = Number(zone.dataset.maxMb);
    var problems = [];
    if (!multiple) selectedFiles[zoneId] = [];
    if (!multiple && fileList.length > 1) problems.push('Only one file is allowed here. Using the first file.');
    var files = multiple ? Array.prototype.slice.call(fileList) : [fileList[0]];
    files.forEach(function(file) {
        var error = validateFile(file, kind, maxMb);
        if (error) problems.push(error);
        else selectedFiles[zoneId].push(file);
    });
    showUploadError(zoneId, problems.join(' '));
    if (problems.length > 0) showToast(problems[0], 'error');
    displaySelectedFiles(zoneId);
}

// Draw the file list under the zone
function displaySelectedFiles(zoneId) {
    var zone = document.getElementById(zoneId);
    var list = document.getElementById(zoneId + '-list');
    var files = selectedFiles[zoneId] || [];
    var reorder = zone.dataset.reorder === 'true';
    list.innerHTML = '';
    files.forEach(function(file, index) {
        var item = document.createElement('li');
        item.className = 'file-item';
        var icon = document.createElement('i');
        icon.className = 'bi ' + fileKinds[zone.dataset.kind].icon;
        var info = document.createElement('div');
        info.className = 'file-info';
        info.innerHTML = '<div class="file-name"></div><div class="file-size">' + formatFileSize(file.size) + '</div>';
        info.firstChild.textContent = (reorder ? (index + 1) + '. ' : '') + file.name;
        item.appendChild(icon);
        item.appendChild(info);
        if (reorder) {
            item.appendChild(makeIconButton('bi-arrow-up', 'Move ' + file.name + ' up', function() {
                moveFile(zoneId, index, -1);
            }));
            item.appendChild(makeIconButton('bi-arrow-down', 'Move ' + file.name + ' down', function() {
                moveFile(zoneId, index, 1);
            }));
        }
        var remove = makeIconButton('bi-trash', 'Remove ' + file.name, function() {
            removeFile(zoneId, index);
        });
        remove.classList.add('danger');
        item.appendChild(remove);
        list.appendChild(item);
    });
    document.dispatchEvent(new CustomEvent('filechange', {
        detail: zoneId
    }));
}

function makeIconButton(iconClass, label, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    button.setAttribute('aria-label', label);
    button.innerHTML = '<i class="bi ' + iconClass + '"></i>';
    button.addEventListener('click', onClick);
    return button;
}

function removeFile(zoneId, index) {
    selectedFiles[zoneId].splice(index, 1);
    displaySelectedFiles(zoneId);
}

// Move a file up (-1) or down (+1) by swapping it with its neighbour
function moveFile(zoneId, index, direction) {
    var files = selectedFiles[zoneId];
    var newIndex = index + direction;
    if (newIndex < 0 || newIndex >= files.length) return;
    var temp = files[index];
    files[index] = files[newIndex];
    files[newIndex] = temp;
    displaySelectedFiles(zoneId);
}

function clearFiles(zoneId) {
    selectedFiles[zoneId] = [];
    showUploadError(zoneId, '');
    var input = document.getElementById(zoneId + '-input');
    if (input) input.value = '';
    displaySelectedFiles(zoneId);
}

// Change what a zone accepts (used by the convert page when the tab changes)
function setZoneKind(zoneId, kind, multiple) {
    var zone = document.getElementById(zoneId);
    zone.dataset.kind = kind;
    zone.dataset.multiple = multiple;
    var input = document.getElementById(zoneId + '-input');
    input.accept = fileKinds[kind].accept;
    input.multiple = multiple;
    document.getElementById(zoneId + '-hint').textContent = 'Accepted: ' + fileKinds[kind].name + ' - up to ' + zone.dataset.maxMb + ' MB' + (multiple ? ' each' : '');
    clearFiles(zoneId);
}

document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('.upload-zone').forEach(function(zone) {
        var id = zone.id;
        var input = document.getElementById(id + '-input');
        selectedFiles[id] = [];
        setZoneKind(id, zone.dataset.kind, zone.dataset.multiple === 'true');
        document.getElementById(id + '-pick').addEventListener('click', function() {
            input.click();
        });
        input.addEventListener('change', function() {
            if (input.files.length) handleFileSelection(id, input.files);
            input.value = '';
        });
        ['dragenter', 'dragover'].forEach(function(name) {
            zone.addEventListener(name, function(e) {
                e.preventDefault();
                zone.classList.add('drag-over');
            });
        });
        ['dragleave', 'drop'].forEach(function(name) {
            zone.addEventListener(name, function(e) {
                e.preventDefault();
                zone.classList.remove('drag-over');
            });
        });
        zone.addEventListener('drop', function(e) {
            if (e.dataTransfer.files.length) handleFileSelection(id, e.dataTransfer.files);
        });
    });
});

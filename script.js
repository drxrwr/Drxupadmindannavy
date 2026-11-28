const PIN_STORAGE_KEY = "vcf_access_pin";
const PIN_RECHECK_MS = 30000;
const API_BASE_URL = "https://backendutama-project-omega.vercel.app";
let pinRecheckTimer = null;

async function verifyPin(pin) {
  const response = await fetch(`${API_BASE_URL}/api/verify-pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  });
  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.error || "PIN salah atau sudah berubah.");
  }

  return result;
}

function showApp() {
  document.getElementById("authScreen").hidden = true;
  document.getElementById("appShell").hidden = false;
}

function showLogin(message = "") {
  localStorage.removeItem(PIN_STORAGE_KEY);
  document.getElementById("appShell").hidden = true;
  document.getElementById("authScreen").hidden = false;

  const pinStatus = document.getElementById("pinStatus");
  pinStatus.className = message ? "error" : "";
  pinStatus.textContent = message;

  if (pinRecheckTimer) {
    clearInterval(pinRecheckTimer);
    pinRecheckTimer = null;
  }
}

function startPinRecheck() {
  if (pinRecheckTimer) clearInterval(pinRecheckTimer);

  pinRecheckTimer = setInterval(async () => {
    const savedPin = localStorage.getItem(PIN_STORAGE_KEY);
    if (!savedPin) {
      showLogin();
      return;
    }

    try {
      await verifyPin(savedPin);
    } catch {
      showLogin("PIN sudah berubah. Masukkan PIN lagi.");
    }
  }, PIN_RECHECK_MS);
}

async function unlockWithPin(pin) {
  await verifyPin(pin);
  localStorage.setItem(PIN_STORAGE_KEY, pin);
  showApp();
  startPinRecheck();
}

document.getElementById("pinButton").addEventListener("click", async function () {
  const pinInput = document.getElementById("pinInput");
  const pinStatus = document.getElementById("pinStatus");
  const pin = pinInput.value.trim();

  if (!pin) {
    pinStatus.className = "error";
    pinStatus.textContent = "PIN wajib diisi.";
    return;
  }

  pinStatus.className = "";
  pinStatus.textContent = "Memeriksa PIN...";

  try {
    await unlockWithPin(pin);
    pinInput.value = "";
  } catch (error) {
    showLogin(error.message || "PIN salah.");
  }
});

document.getElementById("pinInput").addEventListener("keydown", function (event) {
  if (event.key === "Enter") {
    document.getElementById("pinButton").click();
  }
});

window.addEventListener("load", function () {
  const savedPin = localStorage.getItem(PIN_STORAGE_KEY);

  if (!savedPin) {
    showLogin();
    return;
  }

  showApp();
  startPinRecheck();

  verifyPin(savedPin).catch(() => {
    showLogin("PIN sudah berubah. Masukkan PIN lagi.");
  });
});

const fileColumns = document.getElementById("fileColumns");
const downloadZip = document.getElementById("downloadZip");
const defaultColumnCount = 20;
let bulkUploadVersion = 0;
let bulkReading = false;
let hasBulkUpload = false;

function updateZipButton() {
  downloadZip.disabled = bulkReading ||
    !Array.from(fileColumns.querySelectorAll("textarea")).some(area => area.value.trim());
}

fileColumns.addEventListener("input", () => {
  setBatchStatus("zipStatus", "");
  updateZipButton();
});

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`File ${file.name} tidak dapat dibaca. Coba upload ulang.`));
    reader.onabort = () => reject(new Error(`Pembacaan file ${file.name} dibatalkan.`));
    reader.readAsText(file);
  });
}

function setBatchStatus(id, message, isError = false) {
  const status = document.getElementById(id);
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function formatPhoneNumber(number) {
  const clean = (number || "").trim().replace(/[^\d+]/g, "");
  if (!clean) return "";
  if (clean.startsWith("+")) return `+${clean.slice(1).replace(/\D/g, "")}`;
  if (clean.startsWith("0")) return `+62${clean.slice(1).replace(/\D/g, "")}`;
  return `+${clean.replace(/\D/g, "")}`;
}

function createFileBox(i) {
  const box = document.createElement("div");
  box.className = "file-box";

  const filename = document.createElement("input");
  filename.placeholder = `Nama file untuk kolom ${i}`;
  filename.className = "file-name";
  filename.autocapitalize = "off";
  filename.spellcheck = false;
  filename.setAttribute("aria-label", `Nama file untuk kolom ${i}`);

  const textarea = document.createElement("textarea");
  textarea.placeholder = "Isi nomor (satu per baris)";
  textarea.setAttribute("aria-label", `Isi nomor untuk kolom ${i}`);

  // ===== TAMBAHAN UPLOAD =====
  const upload = document.createElement("input");
  upload.type = "file";
  upload.accept = ".txt,text/plain";
  upload.setAttribute("aria-label", `Upload file untuk kolom ${i}`);

  const source = document.createElement("p");
  source.className = "file-source";
  source.hidden = true;

  upload.addEventListener("change", async function () {
    const file = this.files[0];
    if (!file) return;

    const version = bulkUploadVersion;

    try {
      const text = await readTextFile(file);
      if (version !== bulkUploadVersion || !box.isConnected || this.files[0] !== file) return;
      textarea.value = text;
      box.dataset.sourceName = file.name;
      source.textContent = `File sumber: ${file.name}`;
      source.hidden = false;
      setBatchStatus("bulkUploadStatus", "");
      setBatchStatus("zipStatus", "");
      document.getElementById("bulkFileOrder").hidden = true;
      updateZipButton();
    } catch (error) {
      if (version === bulkUploadVersion && box.isConnected && this.files[0] === file) {
        alert(error.message);
      }
    }
  });
  // ==========================

  const button = document.createElement("button");
  button.textContent = "Download .vcf";
  button.addEventListener("click", () => {
    const vcf = generateVCF(filename.value.trim(), textarea.value.trim());
    downloadFile(new Blob([vcf.content], { type: "text/vcard" }), vcf.name);
  });

  box.appendChild(filename);
  box.appendChild(upload);
  box.appendChild(source);
  box.appendChild(textarea);
  box.appendChild(button);

  return box;
}

for (let i = 1; i <= defaultColumnCount; i++) {
  fileColumns.appendChild(createFileBox(i));
}

document.getElementById("bulkFiles").addEventListener("change", async function () {
  const files = Array.from(this.files);
  this.value = "";
  if (!files.length) return;

  if (files.some(file => !/\.txt$/i.test(file.name))) {
    setBatchStatus("bulkUploadStatus", "Pilih file TXT saja. Isi kolom belum diubah.", true);
    return;
  }

  const version = ++bulkUploadVersion;
  bulkReading = true;
  fileColumns.inert = true;
  updateZipButton();
  setBatchStatus("bulkUploadStatus", "Membaca " + files.length + " file...");
  setBatchStatus("zipStatus", "");

  try {
    const texts = await Promise.all(files.map(readTextFile));
    if (version !== bulkUploadVersion) return;

    // Nama yang disiapkan sebelum upload pertama tetap dipakai.
    const previousNames = hasBulkUpload ? [] :
      Array.from(fileColumns.querySelectorAll(".file-name"), input => input.value);
    const columns = document.createDocumentFragment();
    const orderItems = document.createDocumentFragment();
    const columnCount = Math.max(defaultColumnCount, files.length);

    for (let index = 0; index < columnCount; index++) {
      const box = createFileBox(index + 1);
      box.querySelector(".file-name").value = previousNames[index] ?? "";
      columns.appendChild(box);

      const file = files[index];
      if (!file) continue;
      box.dataset.sourceName = file.name;
      const upload = box.querySelector('input[type="file"]');
      try {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        upload.files = transfer.files;
      } catch {
        // Label sumber tetap menunjukkan file di browser tanpa DataTransfer.
      }
      box.querySelector("textarea").value = texts[index];
      const source = box.querySelector(".file-source");
      source.textContent = "File sumber: " + file.name;
      source.hidden = false;

      const item = document.createElement("li");
      item.textContent = "Kolom " + (index + 1) + " ← " + file.name;
      orderItems.appendChild(item);
    }

    fileColumns.replaceChildren(columns);
    const order = document.getElementById("bulkFileOrder");
    order.replaceChildren(orderItems);
    order.hidden = false;
    if (hasBulkUpload) {
      document.getElementById("bulkNames").value = "";
      setBatchStatus("bulkNamesStatus", "");
    }
    hasBulkUpload = true;
    setBatchStatus("bulkUploadStatus", files.length + " file TXT dimuat. Unggahan sebelumnya sudah diganti.");
  } catch (error) {
    if (version === bulkUploadVersion) {
      setBatchStatus("bulkUploadStatus", error.message + " Isi kolom belum diubah.", true);
    }
  } finally {
    if (version === bulkUploadVersion) {
      bulkReading = false;
      fileColumns.inert = false;
      updateZipButton();
    }
  }
});

document.getElementById("applyBulkNames").addEventListener("click", function () {
  const names = document.getElementById("bulkNames").value.split(/\r\n?|\n/).map(name => name.trim());
  while (names.length && names[names.length - 1] === "") names.pop();
  const inputs = document.querySelectorAll(".file-name");

  if (!names.length) {
    setBatchStatus("bulkNamesStatus", "Isi daftar nama file terlebih dahulu.", true);
    return;
  }
  if (names.length > inputs.length) {
    setBatchStatus("bulkNamesStatus", `Maksimal ${inputs.length} baris nama. Kamu mengisi ${names.length} baris; nama kolom belum diubah.`, true);
    return;
  }

  names.forEach((name, index) => inputs[index].value = name);
  setBatchStatus("bulkNamesStatus", `${names.filter(Boolean).length} nama diterapkan sesuai urutan baris. Besar-kecil huruf tetap sesuai input.`);
});

function generateVCF(fileName, rawText, fallbackName = "contacts") {
  const namaAdmin = document.getElementById("namaAdmin").value.trim() || "ADMIN";
  const namaNavy = document.getElementById("namaNavy").value.trim() || "NAVY";
  const awal = document.getElementById("pilihanAwal").value;
  const urutan = document.getElementById("urutan").value;
  const jumlahAwal = parseInt(document.getElementById("jumlahAwal").value) || 0;

  const tambahanAdmin = document.getElementById("extraAdmin").value.trim().split('\n').filter(Boolean);
  const tambahanNavy = document.getElementById("extraNavy").value.trim().split('\n').filter(Boolean);

  let numbers = rawText
    .split('\n')
    .map(n => n.trim())
    .filter(Boolean)
    .map(formatPhoneNumber)
    .filter(n => n.length >= 10)
    .filter(n => /^(\+\d{10,})$/.test(n));

  if (urutan === "bawah") numbers = numbers.reverse();

  let adminList = [];
  let navyList = [];
  let extraAdminList = [];
  let extraNavyList = [];

  let adminCount = 0;
  let navyCount = 0;
  const isAdmin = awal === "admin";

  numbers.forEach((num, index) => {
    let label;

    if ((isAdmin && index < jumlahAwal) || (!isAdmin && index >= jumlahAwal)) {
      adminCount++;
      label = fileName ? `${namaAdmin} ${fileName} ${adminCount}` : `${namaAdmin} ${adminCount}`;
      adminList.push({ name: label, phone: num });
    } else {
      navyCount++;
      label = fileName ? `${namaNavy} ${fileName} ${navyCount}` : `${namaNavy} ${navyCount}`;
      navyList.push({ name: label, phone: num });
    }
  });

  tambahanAdmin.forEach(n => {
    const nomorFix = formatPhoneNumber(n);

    if (/^(\+\d{10,})$/.test(nomorFix)) {
      adminCount++;
      const label = fileName ? `${namaAdmin} ${fileName} ${adminCount}` : `${namaAdmin} ${adminCount}`;
      extraAdminList.push({ name: label, phone: nomorFix });
    }
  });

  tambahanNavy.forEach(n => {
    const nomorFix = formatPhoneNumber(n);

    if (/^(\+\d{10,})$/.test(nomorFix)) {
      navyCount++;
      const label = fileName ? `${namaNavy} ${fileName} ${navyCount}` : `${namaNavy} ${navyCount}`;
      extraNavyList.push({ name: label, phone: nomorFix });
    }
  });

  const contacts = [
    ...adminList,
    ...extraAdminList,
    ...navyList,
    ...extraNavyList
  ];

  let vcfContent = contacts
    .map(
      c => `BEGIN:VCARD\nVERSION:3.0\nFN:${c.name}\nTEL;TYPE=CELL:${c.phone}\nEND:VCARD`
    )
    .join('\n');

  const prefixInput = document.getElementById("prefixFile").value.trim();
  const prefix = prefixInput ? prefixInput : "ADMIN NAVY";

  return { name: `${prefix} ${fileName || fallbackName}.vcf`, content: vcfContent };
}

function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

downloadZip.addEventListener("click", () => {
  const entries = [];
  const usedNames = new Set();
  let skipped = 0;

  try {
    for (const box of fileColumns.querySelectorAll(".file-box")) {
      const rawText = box.querySelector("textarea").value.trim();
      if (!rawText) continue;

      const fileName = box.querySelector(".file-name").value.trim();
      const sourceName = box.dataset.sourceName?.replace(/\.txt$/i, "");
      const vcf = generateVCF(fileName, rawText, sourceName || "contacts");
      if (!vcf.content) {
        skipped++;
        continue;
      }

      const basename = vcf.name.slice(0, -4).replace(/[/\\:*?"<>|\p{Cc}]/gu, "_");
      let name = basename + ".vcf";
      let suffix = 2;
      while (usedNames.has(name.toLowerCase())) {
        name = basename + " (" + suffix + ").vcf";
        suffix++;
      }

      usedNames.add(name.toLowerCase());
      entries.push({ name, content: vcf.content });
    }

    if (!entries.length) {
      setBatchStatus("zipStatus", "Belum ada nomor kontak valid untuk diunduh.", true);
      return;
    }

    downloadFile(createZip(entries), "ADMIN NAVY.zip");
    const skippedMessage = skipped ? " " + skipped + " kolom tanpa nomor valid dilewati." : "";
    setBatchStatus("zipStatus", "ZIP berisi " + entries.length + " file VCF." + skippedMessage);
  } catch (error) {
    setBatchStatus("zipStatus", error.message || "ZIP gagal dibuat. Coba ulangi.", true);
  }
});

/* ===== FITUR LAIN TETAP ===== */

function bagiKeKolom() {
  const text = document.getElementById("bulkInput").value.trim();
  const lines = text.split(/\r\n?|\n/).map(line => line.trim());
  const groups = text ? lines.join("\n").split(/\n{2,}/) : [];
  const boxes = Array.from(fileColumns.querySelectorAll(".file-box"));
  const newColumns = document.createDocumentFragment();

  for (let index = boxes.length; index < groups.length; index++) {
    const box = createFileBox(index + 1);
    boxes.push(box);
    newColumns.appendChild(box);
  }
  fileColumns.appendChild(newColumns);

  bulkUploadVersion++;
  bulkReading = false;
  fileColumns.inert = false;
  boxes.forEach((box, index) => {
    box.querySelector("textarea").value = groups[index] ?? "";
    box.querySelector('input[type="file"]').value = "";
    const source = box.querySelector(".file-source");
    source.textContent = "";
    source.hidden = true;
    delete box.dataset.sourceName;
  });

  const order = document.getElementById("bulkFileOrder");
  order.replaceChildren();
  order.hidden = true;
  setBatchStatus("bulkUploadStatus", "");
  setBatchStatus("zipStatus", "");
  updateZipButton();
}

/* ===== ISI OTOMATIS (UPGRADE) ===== */
function isiOtomatis() {
  const rangeInput = document.getElementById("rangeNomor").value.trim();
  const perBagian = parseInt(document.getElementById("perBagian").value.trim());

  const match = rangeInput.match(/^([A-Za-z]*)(\d+)-(\d+)$/);

  if (!match || isNaN(perBagian) || perBagian <= 0) {
    alert("Format salah! Contoh: 23-50 atau TIL23-50");
    return;
  }

  let prefix = match[1] || "";
  let mulaiStr = match[2];
  let akhirStr = match[3];

  let mulai = parseInt(mulaiStr);
  let akhir = parseInt(akhirStr);

  if (mulai > akhir) {
    alert("Angka awal tidak boleh lebih besar dari angka akhir!");
    return;
  }

  const digitLength = mulaiStr.length;
  const fileInputs = document.querySelectorAll(".file-name");

  let counter = 0;

  for (let i = mulai; i <= akhir; i += perBagian) {
    if (!fileInputs[counter]) break;

    if (perBagian === 1) {
      const num = String(i).padStart(digitLength, '0');
      fileInputs[counter].value = `${prefix}${num}`;
    } else {
      const from = String(i).padStart(digitLength, '0');
      const to = String(Math.min(i + perBagian - 1, akhir)).padStart(digitLength, '0');

      fileInputs[counter].value = `${prefix}${from}-${to}`;
    }

    counter++;
  }
}

function hapusOtomatis() {
  const fileInputs = document.querySelectorAll(".file-name");
  fileInputs.forEach(input => input.value = "");
}

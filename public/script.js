// --- Global State Variables (Updated for Font/Color) ---
let positions = {
    // Initial default settings for each field. Ensure these match your HTML's default values.
    Name: { x: 250, y: 300, placeholder: "[SAMPLE NAME]", size: 30, fontStyle: 'Helvetica-Bold', fontColor: '#000000' },
    Course: { x: 250, y: 250, placeholder: "[SAMPLE COURSE]", size: 20, fontStyle: 'Helvetica', fontColor: '#000000' },
    Date: { x: 500, y: 100, placeholder: "[DD/MM/YYYY]", size: 16, fontStyle: 'Helvetica', fontColor: '#000000' } 
};
let activeField = 'Name';    // Tracks the field currently being positioned for click-to-place
let pdfScale = 1.5;          // Must match the scale used in renderPdfToCanvas for accurate coordinates

// --- DOM Elements (UNMODIFIED) ---
const previewModal = document.getElementById('previewModal');
const closePreviewBtn = document.getElementById('closePreviewBtn');
const previewBtn = document.getElementById('previewBtn');
const applyPositionBtn = document.getElementById('applyPositionBtn');
const pdfCanvas = document.getElementById('pdfCanvas');
const templateFile = document.getElementById("templateFile");
const excelForm = document.getElementById("excelForm");
const submitBtn = document.getElementById("submitBtn");
const statusDiv = document.getElementById("status");


// Function to update the file name span
function updateFileName(input) {
    const fileNameSpan = input.nextElementSibling;
    if (input.files.length > 0) {
        fileNameSpan.textContent = input.files[0].name;
    } else {
        fileNameSpan.textContent = fileNameSpan.getAttribute('data-default');
    }
}

// Function to render PDF Blob onto Canvas using PDF.js
async function renderPdfToCanvas(pdfBlob) {
    const url = URL.createObjectURL(pdfBlob);
    try {
        const pdf = await pdfjsLib.getDocument(url).promise;
        const page = await pdf.getPage(1);
        
        const viewport = page.getViewport({ scale: pdfScale }); 
        pdfCanvas.height = viewport.height;
        pdfCanvas.width = viewport.width;

        const renderContext = {
            canvasContext: pdfCanvas.getContext('2d'),
            viewport: viewport
        };
        await page.render(renderContext).promise;
        
    } catch (error) {
        console.error("PDF.js rendering error:", error);
        statusDiv.innerText = "❌ Preview rendering failed. Check browser console.";
    } finally {
        URL.revokeObjectURL(url);
    }
}


// Function to call server to generate a single preview PDF
async function generatePreview() {
    if (!templateFile.files[0]) {
        statusDiv.innerText = "⚠️ Upload the template PDF first to preview!";
        return;
    }

    const formData = new FormData();
    formData.append("template", templateFile.files[0]);
    
    // Append ALL current position data, including new font/color settings
    for (const key in positions) {
        if (positions.hasOwnProperty(key)) {
            formData.append(`placeholder_${key}`, positions[key].placeholder); 
            formData.append(`posX_${key}`, positions[key].x);
            formData.append(`posY_${key}`, positions[key].y);
            formData.append(`size_${key}`, positions[key].size);
            formData.append(`fontStyle_${key}`, positions[key].fontStyle); 
            formData.append(`fontColor_${key}`, positions[key].fontColor); 
        }
    }

    try {
        statusDiv.innerText = `⏳ Generating preview for ${activeField}... Click PDF to position.`;
        
        const res = await fetch("/preview", { method: "POST", body: formData }); 
        
        if (!res.ok) {
            const errorText = await res.text();
            throw new Error(`Server returned status ${res.status}: ${errorText || "Server error generating PDF."}`);
        }

        const pdfBlob = await res.blob();
        await renderPdfToCanvas(pdfBlob);
        
        statusDiv.innerText = `✅ Preview updated. Current Field: ${activeField}. Click PDF to reposition.`;

    } catch (error) {
        console.error("Preview error:", error);
        statusDiv.innerText = "❌ Could not generate preview: " + error.message;
    }
}

// --- NEW: Handle click on Canvas (Click-to-Place Logic) ---
pdfCanvas.addEventListener('click', (e) => {
    // 1. Get click position relative to the canvas
    const rect = pdfCanvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // 2. Convert click pixel coordinates to PDF coordinates (bottom-left origin)
    
    // Get the page height in PDF points (based on the scale factor)
    const pageHeightPoints = pdfCanvas.height / pdfScale;
    
    // Calculate normalized X (from left edge)
    const newX = Math.round((clickX / rect.width) * (pdfCanvas.width / pdfScale));

    // Calculate normalized Y (from bottom edge)
    // Screen Y (clickY) is measured from the top, PDF Y (newY) is measured from the bottom.
    const normalizedYFromTop = (clickY / rect.height) * pageHeightPoints;
    const newY = Math.round(pageHeightPoints - normalizedYFromTop); 
    
    // 3. Update global state for the active field
    positions[activeField].x = newX;
    positions[activeField].y = newY;
    
    // 4. Update the input controls in the modal immediately
    document.getElementById(`posX_${activeField}`).value = newX;
    document.getElementById(`posY_${activeField}`).value = newY;

    // 5. Refresh the preview with the new coordinates
    generatePreview();
});

// --- Event Listeners ---

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("templateFile").addEventListener('change', function() {
        updateFileName(this);
    });
    document.getElementById("excelFile").addEventListener('change', function() {
        updateFileName(this);
    });
    
    statusDiv.innerText = `Ready to start.`;
    
    // Listener for radio button change (updates active field for click-to-place)
    const fieldSelectors = document.getElementsByName('activeField');
    fieldSelectors.forEach(radio => {
        radio.addEventListener('change', (e) => {
            activeField = e.target.value;
            statusDiv.innerText = `Active Field set to: ${activeField}. Click PDF to position.`;
        });
    });
});

// Modal open (loads all settings into controls)
previewBtn.addEventListener('click', () => {
    if (!templateFile.files[0]) {
        statusDiv.innerText = "⚠️ Upload the template PDF first!";
        return;
    }
    previewModal.style.display = 'block';
    
    // Function to load all settings into controls
    const loadFieldSettings = (key) => {
        document.getElementById(`posX_${key}`).value = positions[key].x;
        document.getElementById(`posY_${key}`).value = positions[key].y;
        document.getElementById(`${key.toLowerCase()}Placeholder`).value = positions[key].placeholder;
        document.getElementById(`fontStyle_${key}`).value = positions[key].fontStyle; 
        document.getElementById(`fontColor_${key}`).value = positions[key].fontColor; 
    }
    
    loadFieldSettings('Name');
    loadFieldSettings('Course');
    loadFieldSettings('Date');

    // Set the radio button for the currently active field
    const activeRadio = document.querySelector(`input[name="activeField"][value="${activeField}"]`);
    if (activeRadio) activeRadio.checked = true;

    generatePreview();
});

// Modal close
closePreviewBtn.addEventListener('click', () => {
    previewModal.style.display = 'none';
});

// Apply position and refresh (updates state from manual input of all fields, including font/color)
applyPositionBtn.addEventListener('click', () => {
    
    // 1. Update global variables from manual inputs
    const updatePosition = (key) => {
        const posXInput = document.getElementById(`posX_${key}`);
        const posYInput = document.getElementById(`posY_${key}`);
        const nameInput = document.getElementById(`${key.toLowerCase()}Placeholder`);
        const fontStyleInput = document.getElementById(`fontStyle_${key}`); 
        const fontColorInput = document.getElementById(`fontColor_${key}`); 

        if (posXInput && posYInput && nameInput && fontStyleInput && fontColorInput) {
            // Use || to fallback to current value if manual input is empty/NaN
            positions[key].x = parseInt(posXInput.value) || positions[key].x;
            positions[key].y = parseInt(posYInput.value) || positions[key].y;
            positions[key].placeholder = nameInput.value;
            positions[key].fontStyle = fontStyleInput.value; 
            positions[key].fontColor = fontColorInput.value; 
        } else {
             console.error(`❌ Missing input field for ${key}. Check HTML IDs.`);
        }
    };
    
    updatePosition('Name');
    updatePosition('Course');
    updatePosition('Date');

    // 2. Refresh preview
    generatePreview();
});

// Main Form Submission Handler (appends all final data to server)
excelForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const templateFile = document.getElementById("templateFile").files[0];
    const excelFile = document.getElementById("excelFile").files[0];
    const uploadList = document.getElementById("uploadList");

    statusDiv.classList.remove('success', 'error');
    uploadList.innerHTML = "";

    if (!templateFile || !excelFile) {
        statusDiv.innerText = "⚠️ Please upload both the PDF template and the data file!";
        return;
    }

    const formData = new FormData();
    formData.append("template", templateFile);
    formData.append("file", excelFile);
    
    // --- Append ALL settings to main upload ---
    for (const key in positions) {
        if (positions.hasOwnProperty(key)) {
            formData.append(`posX_${key}`, positions[key].x);
            formData.append(`posY_${key}`, positions[key].y);
            formData.append(`size_${key}`, positions[key].size);
            formData.append(`fontStyle_${key}`, positions[key].fontStyle); 
            formData.append(`fontColor_${key}`, positions[key].fontColor); 
        }
    }
    // --- END MODIFICATION ---

    statusDiv.innerText = "⏳ Uploading and sending certificates...";
    submitBtn.disabled = true;

    try {
        const res = await fetch("/upload", { method: "POST", body: formData });

        if (!res.ok) {
            const errorText = await res.text();
            throw new Error(`Server returned status ${res.status}: ${errorText || res.statusText}`);
        }

        const text = await res.text();
        statusDiv.innerText = text;
        statusDiv.classList.add('success'); 

        // Read Excel file locally for preview
        const reader = new FileReader();
        reader.onload = function (e) {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: "array" });
                const sheet = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);

                const indicator = text.includes("failed") ? "⚠️" : "✅"; 

                sheet.forEach(row => {
                    const li = document.createElement("li");
                    const name = row.Name || 'N/A';
                    const email = row.Email || 'N/A';
                    li.textContent = `${name} (${email}) ${indicator}`;
                    uploadList.appendChild(li);
                });
            } catch (xlsxError) {
                console.warn("Could not read file locally for preview list:", xlsxError);
            }
        };
        reader.readAsArrayBuffer(excelFile);

    } catch (err) {
        console.error("Upload Error:", err);
        statusDiv.innerText = "❌ Failed! " + (err.message || "An unknown error occurred.");
        statusDiv.classList.add('error'); 
    } finally {
        submitBtn.disabled = false;
    }
});
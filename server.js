const express = require("express");
const multer = require("multer");
const XLSX = require("xlsx");
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
require("dotenv").config(); // Ensure you have a .env file with SMTP_USER and SMTP_PASS

const app = express();
const PORT = 3000;

// --- Setup ---

const UPLOAD_DIR = "uploads";
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR);
}
const upload = multer({ dest: UPLOAD_DIR });

app.use(express.static("public"));

// Configure Email Transporter (Requires environment variables in a .env file)
const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

// Helper function to convert Hex color string (#RRGGBB) to pdf-lib rgb object
function hexToRgb(hex) {
    const r = parseInt(hex.substring(1, 3), 16) / 255;
    const g = parseInt(hex.substring(3, 5), 16) / 255;
    const b = parseInt(hex.substring(5, 7), 16) / 255;
    return rgb(r, g, b);
}

/**
 * Helper function to draw MULTIPLE text fields on a PDF page with custom alignment.
 * @param {Buffer} templateBytes - The raw bytes of the template PDF
 * @param {Array<Object>} fields - Array of objects: [{text, x, y, size, fontStyle, fontColor, align}]
 */
async function drawFieldsOnPdf(templateBytes, fields) {
    const newPdfDoc = await PDFDocument.load(templateBytes);
    const firstPage = newPdfDoc.getPages()[0];
    
    // Map all available standard fonts for embedding (do this only once per document load)
    const fontMap = {
        'Helvetica': await newPdfDoc.embedFont(StandardFonts.Helvetica),
        'Helvetica-Bold': await newPdfDoc.embedFont(StandardFonts.HelveticaBold),
        'Helvetica-Italic': await newPdfDoc.embedFont(StandardFonts.HelveticaOblique),
        'Times-Roman': await newPdfDoc.embedFont(StandardFonts.TimesRoman),
        'Times-Bold': await newPdfDoc.embedFont(StandardFonts.TimesRomanBold),
        'Courier': await newPdfDoc.embedFont(StandardFonts.Courier),
        'Courier-Bold': await newPdfDoc.embedFont(StandardFonts.CourierBold),
    };
    
    const defaultFont = fontMap['Helvetica'];

    for (const field of fields) {
        const embeddedFont = fontMap[field.fontStyle] || defaultFont;
        const color = field.fontColor ? hexToRgb(field.fontColor) : rgb(0, 0, 0);
        
        let drawX = field.x; // Start with the user-defined X coordinate

        // --- CENTER ALIGNMENT LOGIC ---
        if (field.align === 'center') {
            const textWidth = embeddedFont.widthOfTextAtSize(field.text, field.size);
            
            // Adjust the starting X position so the center of the text aligns with the user's X coordinate
            drawX = field.x - (textWidth / 2);
        }
        // --- END ALIGNMENT LOGIC ---

        firstPage.drawText(field.text, {
            x: drawX, // Use the adjusted X coordinate
            y: field.y, 
            size: field.size || 16,
            font: embeddedFont, 
            color: color,
        });
    }

    return newPdfDoc.save();
}


// --- 1. PREVIEW ROUTE ---
app.post(
    "/preview",
    upload.single("template"),
    async (req, res) => {
        let templatePath;
        try {
            if (!req.file) return res.status(400).send("No template file uploaded.");

            templatePath = req.file.path;
            const templateBytes = fs.readFileSync(templatePath);
            
            // Extract ALL field data from client request
            const fields = [
                {
                    text: req.body.placeholder_Name || "[SAMPLE NAME]",
                    x: parseInt(req.body.posX_Name) || 250,
                    y: parseInt(req.body.posY_Name) || 300,
                    size: parseInt(req.body.size_Name) || 30,
                    fontStyle: req.body.fontStyle_Name || 'Helvetica-Bold',
                    fontColor: req.body.fontColor_Name || '#000000',
                    align: 'center', // FORCE CENTER ALIGNMENT FOR NAME PREVIEW
                },
                {
                    text: req.body.placeholder_Course || "[SAMPLE COURSE]",
                    x: parseInt(req.body.posX_Course) || 250,
                    y: parseInt(req.body.posY_Course) || 250,
                    size: parseInt(req.body.size_Course) || 20,
                    fontStyle: req.body.fontStyle_Course || 'Helvetica',
                    fontColor: req.body.fontColor_Course || '#000000',
                },
                {
                    text: req.body.placeholder_Date || "[DD/MM/YYYY]",
                    x: parseInt(req.body.posX_Date) || 500,
                    y: parseInt(req.body.posY_Date) || 100,
                    size: parseInt(req.body.size_Date) || 16,
                    fontStyle: req.body.fontStyle_Date || 'Helvetica',
                    fontColor: req.body.fontColor_Date || '#000000',
                }
            ];

            const pdfBytes = await drawFieldsOnPdf(templateBytes, fields);
            
            // Send the PDF back to the client for rendering
            res.contentType('application/pdf');
            res.send(Buffer.from(pdfBytes));

        } catch (err) {
            console.error("Preview Error:", err);
            res.status(500).send(`Error generating preview: ${err.message}`);
        } finally {
            if (templatePath && fs.existsSync(templatePath)) fs.unlinkSync(templatePath);
        }
    }
);


// --- 2. MAIN UPLOAD ROUTE ---
app.post(
    "/upload",
    upload.fields([{ name: "file" }, { name: "template" }]),
    async (req, res) => {
        let excelFile, templateFile; 
        let successCount = 0;
        let failCount = 0;

        try {
            if (!req.files || !req.files["file"] || !req.files["template"]) {
                return res.status(400).send("Missing Excel or Template file.");
            }

            excelFile = req.files["file"][0].path;
            templateFile = req.files["template"][0].path;
            
            // Extract ALL customization settings from the form data
            const settings = {
                Name: { 
                    x: parseInt(req.body.posX_Name) || 250, y: parseInt(req.body.posY_Name) || 300, size: parseInt(req.body.size_Name) || 30,
                    fontStyle: req.body.fontStyle_Name || 'Helvetica-Bold', fontColor: req.body.fontColor_Name || '#000000',
                    align: 'center', // FORCE CENTER ALIGNMENT FOR FINAL PDF
                },
                Course: { 
                    x: parseInt(req.body.posX_Course) || 250, y: parseInt(req.body.posY_Course) || 250, size: parseInt(req.body.size_Course) || 20,
                    fontStyle: req.body.fontStyle_Course || 'Helvetica', fontColor: req.body.fontColor_Course || '#000000',
                },
                Date: { 
                    x: parseInt(req.body.posX_Date) || 500, y: parseInt(req.body.posY_Date) || 100, size: parseInt(req.body.size_Date) || 16,
                    fontStyle: req.body.fontStyle_Date || 'Helvetica', fontColor: req.body.fontColor_Date || '#000000',
                }
            };

            const workbook = XLSX.readFile(excelFile);
            const sheetName = workbook.SheetNames[0];
            const sheet = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
            
            const templateBytes = fs.readFileSync(templateFile);
            
            for (const row of sheet) {
                const name = row.Name; 
                const email = row.Email; 
                const course = row.Course; 
                const date = row.Date;   

                if (!name || !email || !course || !date) {
                    console.warn(`⚠️ Skipping row: Missing critical data (Name/Email/Course/Date). Row:`, row);
                    failCount++;
                    continue; 
                }

                // --- Generate Certificate with ALL fields using data from Excel and custom settings ---
                const fieldsToDraw = [
                    { text: name, ...settings.Name },
                    { text: course, ...settings.Course },
                    { text: date, ...settings.Date },
                ];
                
                const pdfBytes = await drawFieldsOnPdf(templateBytes, fieldsToDraw);
                const tempCertPath = path.join(UPLOAD_DIR, `${name}_${Date.now()}.pdf`);
                fs.writeFileSync(tempCertPath, pdfBytes);

                // --- Send Email ---
                let mailOptions = {
                    from: process.env.FROM_EMAIL || process.env.SMTP_USER,
                    to: email,
                    subject: `${course} Certificate - ${name}`, 
                    text: `Hello ${name},\n\nCongratulations! Please find your certificate for the ${course} attached.\n\nBest Regards,\nWorkshop Team`,
                    attachments: [{ filename: `${name}_Certificate.pdf`, path: tempCertPath }]
                };

                try {
                    await transporter.sendMail(mailOptions);
                    console.log(`📧 Sent PDF to ${name} (${email}) for ${course}`);
                    successCount++;
                } catch (error) {
                    console.error(`❌ Failed to send email to ${email}:`, error.message);
                    failCount++;
                } finally {
                    fs.unlinkSync(tempCertPath);
                }
            }

            res.send(`✅ Processed ${sheet.length} participants. Sent ${successCount} emails, failed ${failCount} emails.`);

        } catch (err) {
            console.error("Critical Server Error:", err);
            res.status(500).send(`❌ Error processing files: ${err.message}`);
        } finally {
            if (excelFile && fs.existsSync(excelFile)) fs.unlinkSync(excelFile);
            if (templateFile && fs.existsSync(templateFile)) fs.unlinkSync(templateFile);
        }
    }
);

app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});

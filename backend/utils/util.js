const sharp = require('sharp');
const fs = require('fs');
const util = require('util');

// Promisify fs functions
const access = util.promisify(fs.access);
const unlink = util.promisify(fs.unlink);
const writeFile = util.promisify(fs.writeFile);

async function createThumbnail(imgBuffer, maxWidth, maxHeight) {
    // Remove the data URL prefix (e.g., "data:image/jpeg;base64,")
    //const base64Data = base64Image.replace(/^data:image\/\w+;base64,/, "");

    // Resize the image while maintaining the aspect ratio
    const thumbnail = await sharp(imgBuffer)
        .resize({
            width: maxWidth,
            height: maxHeight,
            fit: sharp.fit.inside, // Maintains aspect ratio
            withoutEnlargement: true // Prevents enlarging the image if it's smaller than the target size
        })
        .toBuffer();    

    // You can return the base64 data with the appropriate data URL prefix
   // return `data:image/png;base64,${thumbnailBase64}`;
   return thumbnail
}

async function deleteFileIfExists(filePath) {
    try {
        // Check if the file exists
        await access(filePath, fs.constants.F_OK);
        
        // File exists, so delete it
        await unlink(filePath);
        console.log(`File ${filePath} was deleted successfully.`);
    } catch (err) {
        if (err.code === 'ENOENT') {
            // File does not exist
            console.log(`File ${filePath} does not exist.`);
        } else {
            // Other errors (e.g., permission issues)
            console.error(`Error deleting file: ${err.message}`);
        }
    }
}

const saveFileToDisk = async (buffer, destinationPath) => {
    await writeFile(destinationPath, buffer)
};
module.exports.createThumbnail = createThumbnail;
module.exports.deleteFile = deleteFileIfExists;
module.exports.saveFileToDisk = saveFileToDisk;
const pool = require("../config/db");
const crypto = require("crypto");
const s3 = require("../config/storage");

const {
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");


const fileUpload = async (req, res) => {

    if (!req.file) {
        return res.status(400).json({
            message: "No file uploaded"
        });
    }

    const { originalname, mimetype, size, buffer } = req.file;
    const userId = req.user.userId;

    const storedName = crypto.randomUUID();

    try {
        // Upload actual file to Neon Object Storage
        await s3.send(
            new PutObjectCommand({
                Bucket: process.env.S3_BUCKET,
                Key: storedName,
                Body: buffer,
                ContentType: mimetype
            })
        );

        // Save file information in PostgreSQL
        const result = await pool.query(
            `INSERT INTO files
            (user_id, original_name, stored_name, mime_type, size)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [userId, originalname, storedName, mimetype, size]
        );

        res.status(201).json({
            message: "File uploaded successfully",
            file: result.rows[0]
        });

    } catch (error) {

        // Remove uploaded object if database insertion fails
        try {
            await s3.send(
                new DeleteObjectCommand({
                    Bucket: process.env.S3_BUCKET,
                    Key: storedName
                })
            );
        } catch (deleteError) {
            console.error("Failed to delete orphaned object:", deleteError.message);
        }

        throw error;
    }
};



const getFiles = async (req, res) => {

    const result = await pool.query(
        `SELECT id, original_name, stored_name, mime_type, size, created_at
            FROM files
            WHERE user_id = $1
            ORDER BY created_at DESC` , [req.user.userId]
    );

    res.json({
        files: result.rows
    });
};



const getFile = async (req, res) => {

    const { id } = req.params;

    const result = await pool.query(
        `SELECT id, original_name, stored_name, mime_type, size, created_at
         FROM files
         WHERE id = $1
         AND user_id = $2`,
        [id, req.user.userId]
    );

    if (result.rows.length === 0) {
        return res.status(404).json({
            message: "File not found"
        });
    }

    const file = result.rows[0];

    res.json({
        file: {
            id: file.id,
            original_name: file.original_name,
            mime_type: file.mime_type,
            size: file.size,
            created_at: file.created_at
        }
    });
};



const deleteFile = async (req, res) => {

    const { id } = req.params;

    const result = await pool.query(
        `SELECT stored_name
         FROM files
         WHERE id = $1
         AND user_id = $2`,
        [id, req.user.userId]
    );

    if (result.rows.length === 0) {
        return res.status(404).json({
            message: "File not found"
        });
    }

    const storedName = result.rows[0].stored_name;

    // Delete the actual object from Neon
    await s3.send(
        new DeleteObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: storedName
        })
    );

    // Delete its metadata from PostgreSQL
    await pool.query(
        `DELETE FROM files
         WHERE id = $1
         AND user_id = $2`,
        [id, req.user.userId]
    );

    res.json({
        message: "File deleted successfully"
    });
};

const downloadFile = async (req, res) => {

    const { id } = req.params;

    const result = await pool.query(
        `SELECT original_name, stored_name, mime_type, size
         FROM files
         WHERE id = $1
         AND user_id = $2`,
        [id, req.user.userId]
    );

    if (result.rows.length === 0) {
        return res.status(404).json({
            message: "File not found"
        });
    }

    const file = result.rows[0];

    try {
        const object = await s3.send(
            new GetObjectCommand({
                Bucket: process.env.S3_BUCKET,
                Key: file.stored_name
            })
        );

        res.attachment(file.original_name);
        res.type(file.mime_type);

        object.Body.pipe(res);

    } catch (error) {

        if (error.name === "NoSuchKey" || error.name === "NotFound") {
            return res.status(404).json({
                message: "File is missing from storage"
            });
        }

        throw error;
    }
};

const renameFile = async (req, res) => {
    const { id } = req.params;
    const { original_name } = req.body;

    if (!original_name || !original_name.trim()) {
        return res.status(400).json({
            message: "File name is required"
        });
    }

    const newName = original_name.trim();

    if (newName.length > 255) {
        return res.status(400).json({
            message: "File name must be 255 characters or less"
        });
    }

    const result = await pool.query(
        `UPDATE files
        SET original_name = $1
        WHERE id = $2
        AND user_id = $3
        RETURNING id, original_name, mime_type, size, created_at`,
        [newName, id, req.user.userId]
    );

    if (result.rows.length === 0) {
        return res.status(404).json({
            message: "File not found"
        });
    }

    res.json({
        message: "File renamed successfully",
        file: result.rows[0]
    });
};

module.exports = { fileUpload, getFiles, getFile, deleteFile, downloadFile, renameFile };
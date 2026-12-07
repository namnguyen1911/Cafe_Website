import {v2 as cloudinary} from "cloudinary"
import { findAllProducts, findProductById, createProduct, updateProductByIdDb, updateProductStock} from "../db/productsDb.js";
import crypto from 'crypto';
// Add Product: /api/product/add
export const addProduct = async (req, res) => {
    try {

        //Safely parse input
        let productData = {};
        const raw = req.body?.productData ?? req.body;
        if (raw) {
            try {
                productData = typeof raw === "string" ? JSON.parse(raw) : raw;
            } catch {
                return res.status(400).json({ success: false, message: "Invalid product data" });
            }
        }

        //Validate the input
        const required = ["name", "description", "price", "offerPrice", "category", "inStock"];

        for (const key of required) {
            if (productData[key] == null || productData[key] === "") {
                return res.status(400).json({ success: false, message: `Missing product field: ${key}` });
            }
        }

        //Type check
        if (!Array.isArray(productData.description) || productData.description.length === 0) {
            return res.status(400).json({ success: false, message: "Description must be a non-empty array" });
        }

        if (typeof productData.price !== "number" || productData.price < 0) {
            return res.status(400).json({ success: false, message: "Invalid price" });
        }

        if (typeof productData.offerPrice !== "number" || productData.offerPrice < 0) {
            return res.status(400).json({ success: false, message: "Invalid offer price" });
        }

        if (typeof productData.inStock !== "boolean") {
            return res.status(400).json({ success: false, message: "Invalid stock value" });
        }


        const images = req.files || []

        let imageUrl = await Promise.all(
            images.map(async(item) => {
                let result = await cloudinary.uploader.upload(item.path,{
                    resource_type: 'image',
                    transformation: [
                        {width: 800, height: 800, crop: 'fill', gravity: 'auto'}, //square 1:1
                        {quality: 'auto', fetch_format: 'auto'}                   //compress & auto-format  
                    ]
                });
                return result.secure_url
            })
        )

        const id = crypto.randomUUID()

        await createProduct({...productData, image: imageUrl, _id: id})

        res.status(201).json({success:true,message:"Product Added"})

    } catch (error) {
        console.log(error.message);
        res.status(500).json({success:false, message: error.message})
    }
}

//Get Product: /api/product/list
export const productList = async (req, res) => {
    try {
        const products = await findAllProducts()

        res.status(200).json({success: true, products})
    } catch (error) {
        console.log(error.message);
        res.status(500).json({success:false, message: error.message})
    }
}

//Get single Product: /api/product/:id
export const productById = async (req, res) => {
    try {
        const {id} = req.params

        if(!id) {
            return res.status(400).json({success: false, message: "Product id is required"})
        }

        const product = await findProductById(id)

        if(!product) {
            return res.status(404).json({success: false, message: "Product not found"})
        }


        res.status(200).json({success: true, product})
    } catch (error) {
        console.log(error.message);
        res.status(500).json({success:false, message: error.message})
    }
}

//put single Product: /api/product/:id
export const updateProductById = async (req, res) => {
    try {
        const {id} = req.params
        if(!id) {
            return res.status(400).json({success: false, message: "Product id is required"})
        }

        const existingProduct = await findProductById(id)
        if(!existingProduct) {
            return res.status(404).json({success: false, message: "Product not found"})
        }

        let productData = {};
        const raw = req.body?.productData ?? req.body;
        if (raw) {
            try {
                productData = typeof raw === "string" ? JSON.parse(raw) : raw;
            } catch {
                return res.status(400).json({ success: false, message: "Invalid product data" });
            }
        }

        //Type check
        if("name" in productData) {
            if (typeof productData.name !== "string") {
                return res.status(400).json({ success: false, message: "name must be a string" });
            }
        }

        if("description" in productData) {
            if (!Array.isArray(productData.description) || productData.description.length === 0) {
                return res.status(400).json({ success: false, message: "Description must be a non-empty array" });
            }
        }

        if("price" in productData) {
            if (typeof productData.price !== "number" || productData.price < 0) {
                return res.status(400).json({ success: false, message: "Invalid price" });
            }
        }
        
        if("offerPrice" in productData) {
            if (typeof productData.offerPrice !== "number" || productData.offerPrice < 0 || productData.offerPrice > productData.price) {
                return res.status(400).json({ success: false, message: "Invalid offer price" });
            }
        }

        if("inStock" in productData) {
            if (typeof productData.inStock !== "boolean") {
                return res.status(400).json({ success: false, message: "Invalid stock value" });
            }
        }

        if ("category" in productData) {
            if (
                typeof productData.category !== "string" ||
                productData.category.trim().length === 0
            ) {
                return res.status(400).json({
                success: false,
                message: "Category must be a non-empty string",
                });
            }
        }

        

        const images = req.files || [];
        // start with existing images; optionally retain subset if client passes retainImages
        const retainImages = Array.isArray(productData.retainImages) ? productData.retainImages : (existingProduct.image || []);
        let imageUrl = retainImages;
        
        if(images.length) {
            const uploaded = await Promise.all(
                images.map(async(item) => {
                    let result = await cloudinary.uploader.upload(item.path,{
                        resource_type: 'image',
                        transformation: [
                            {width: 800, height: 800, crop: 'fill', gravity: 'auto'}, //square 1:1
                            {quality: 'auto', fetch_format: 'auto'}                   //compress & auto-format  
                        ]
                    });
                    return result.secure_url
                })
        )
            imageUrl = [...retainImages, ...uploaded];
        }

        delete productData.retainImages;

        const mergedProduct = {
            name: productData.name ?? existingProduct.name,
            description: productData.description ?? existingProduct.description,
            price: productData.price ?? existingProduct.price,
            offerPrice: productData.offerPrice ?? existingProduct.offerPrice,
            image: imageUrl,
            category: productData.category ?? existingProduct.category,
            inStock: productData.inStock ?? existingProduct.inStock,
        }

        const updated = await updateProductByIdDb(id,mergedProduct)

        res.status(200).json({success:true,message:"Product updated", product: updated})
    } catch (error) {
        if (error.constraint === "products_sales_require_positive_stock") {
            return res.status(409).json({success: false, message: error.message});
        }
        console.log(error.message);
        res.status(500).json({success:false, message: error.message})
    }
}



//Change product inStock: /api/product/stock
export const changeStock = async (req, res) => {
    try {
        const {id, inStock} = req.body

        //Check id
        if(!id) {
            return res.status(400).json({success: false, message: "Product id is required"})
        }

        //Check inStock datatype
        if(typeof inStock !== "boolean") {
            return res.status(400).json({success: false, message: "Invalid stock value"})
        }

        const updated = await updateProductStock(id,inStock)

        if (!updated) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        res.status(200).json({success: true, message: "Stock Updated"})
    } catch (error) {
        if (error.constraint === "products_sales_require_positive_stock") {
            return res.status(409).json({success: false, message: error.message});
        }
        console.log(error.message);
        res.status(500).json({success:false, message: error.message})
    }
}

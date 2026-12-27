import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { v2 as cloudinary } from "cloudinary";


const allowedOrigin = "http://localhost:8081";
const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Vary", "Origin");

  return headers;
}

function jsonResponse(request: Request, data: object, status: number) {
  return Response.json(data, {
    status,
    headers: corsHeaders(request.headers.get("origin")),
  });
}

export async function OPTIONS(request: Request) {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request.headers.get("origin")),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let uploadedPublicId: string | undefined;

  try {
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return jsonResponse(request, { error: "You must sign in first." }, 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        role: true,
        sellerProfile: {
          select: { id: true, status: true },
        },
      },
    });

    if (
      !user ||
      !["SELLER", "ADMIN"].includes(user.role) ||
      !user.sellerProfile ||
      user.sellerProfile.status !== "APPROVED"
    ) {
      return jsonResponse(
        request,
        { error: "Approved seller access required." },
        403
      );
    }

    const { id } = await context.params;

    const product = await prisma.product.findFirst({
      where: {
        id,
        sellerId: user.sellerProfile.id,
      },
      select: { id: true },
    });

    if (!product) {
      return jsonResponse(
        request,
        { error: "Product not found in your store." },
        404
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return jsonResponse(request, { error: "Image file is required." }, 400);
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return jsonResponse(
        request,
        { error: "Only JPEG, PNG and WebP images are allowed." },
        400
      );
    }

    if (file.size === 0 || file.size > MAX_IMAGE_SIZE) {
      return jsonResponse(
        request,
        { error: "Image must be between 1 byte and 2 MB." },
        400
      );
    }

    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      return jsonResponse(
        request,
        { error: "Cloudinary is not configured on the server." },
        500
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    const result = await cloudinary.uploader.upload(
      `data:${file.type};base64,${buffer.toString("base64")}`,
      {
        folder: `grape/products/${product.id}`,
        resource_type: "image",
      }
    );

    uploadedPublicId = result.public_id;

    const image = await prisma.productImage.create({
      data: {
        productId: product.id,
        url: result.secure_url,
        storageKey: result.public_id,
      },
    });

    return jsonResponse(request, { image }, 201);
  } catch (error) {
    console.error("Product image upload error:", error);

    if (uploadedPublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId);
      } catch (cleanupError) {
        console.error("Cloudinary cleanup error:", cleanupError);
      }
    }

    return jsonResponse(
      request,
      { error: "Unable to upload product image." },
      500
    );
  }
}

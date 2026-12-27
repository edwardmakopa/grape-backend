
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const allowedOrigin = "http://localhost:8081";

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  headers.set("Vary", "Origin");

  return headers;
}

function jsonResponse(
  request: Request,
  data: object,
  status: number
) {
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

export async function POST(request: Request) {
  try {
    // 1. Verify the logged-in user
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return jsonResponse(
        request,
        { error: "You must sign in first." },
        401
      );
    }

    // 2. Read application details
    const body = await request.json();

    const storeName =
      typeof body.storeName === "string"
        ? body.storeName.trim()
        : "";

    const description =
      typeof body.description === "string"
        ? body.description.trim()
        : "";

    const phone =
      typeof body.phone === "string"
        ? body.phone.trim()
        : "";

    if (storeName.length < 3 || storeName.length > 60) {
      return jsonResponse(
        request,
        { error: "Store name must be between 3 and 60 characters." },
        400
      );
    }

    if (description.length > 500 || phone.length > 20) {
      return jsonResponse(
        request,
        { error: "Description or phone number is too long." },
        400
      );
    }

    // 3. Generate a URL-friendly store slug
    const storeSlug = storeName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    if (!storeSlug) {
      return jsonResponse(
        request,
        { error: "Please provide a valid store name." },
        400
      );
    }

    // 4. Check whether the user already has a seller profile
    const existingProfile = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
    });

    if (existingProfile) {
      return jsonResponse(
        request,
        { error: "You already have a seller profile." },
        409
      );
    }

    // 5. Create the application
    const seller = await prisma.sellerProfile.create({
      data: {
        userId: session.user.id,
        storeName,
        storeSlug,
        description: description || null,
        phone: phone || null,
      },
      select: {
        id: true,
        storeName: true,
        storeSlug: true,
        status: true,
        createdAt: true,
      },
    });

    return jsonResponse(
      request,
      {
        message: "Seller application submitted successfully.",
        seller,
      },
      201
    );
  } catch (error) {
    console.error("Seller application error:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return jsonResponse(
        request,
        { error: "This store name is already taken." },
        409
      );
    }

    return jsonResponse(
      request,
      { error: "Unable to submit seller application." },
      500
    );
  }
}


import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const allowedOrigin = "http://localhost:8081";

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );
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

export async function GET(request: Request) {
  try {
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

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        role: true,
        sellerProfile: {
          select: {
            id: true,
            storeName: true,
            storeSlug: true,
            status: true,
            products: {
              include: {
                category: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
                images: {
                  orderBy: { sortOrder: "asc" },
                },
              },
              orderBy: {
                createdAt: "desc",
              },
            },
          },
        },
      },
    });

    if (!user || !["SELLER", "ADMIN"].includes(user.role)) {
      return jsonResponse(
        request,
        { error: "Seller access required." },
        403
      );
    }

    if (!user.sellerProfile) {
      return jsonResponse(
        request,
        { error: "You do not have a seller profile." },
        404
      );
    }

    if (user.sellerProfile.status !== "APPROVED") {
      return jsonResponse(
        request,
        {
          error: "Your seller application is not yet approved.",
          status: user.sellerProfile.status,
        },
        403
      );
    }

    const { products, ...store } = user.sellerProfile;

    return jsonResponse(
      request,
      {
        store,
        products,
        totalProducts: products.length,
      },
      200
    );
  } catch (error) {
    console.error("Seller products error:", error);

    return jsonResponse(
      request,
      { error: "Unable to retrieve your products." },
      500
    );
  }
}

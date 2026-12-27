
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
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return jsonResponse(request, {
        error: "You must sign in first.",
      }, 401);
    }

    if (session.user.role !== "ADMIN") {
      return jsonResponse(request, {
        error: "Administrator access required.",
      }, 403);
    }

    const { id } = await params;

    if (!id || id.length > 100) {
      return jsonResponse(request, {
        error: "Invalid seller application ID.",
      }, 400);
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        storeName: true,
        status: true,
      },
    });

    if (!seller) {
      return jsonResponse(request, {
        error: "Seller application not found.",
      }, 404);
    }

    if (seller.status !== "PENDING") {
      return jsonResponse(request, {
        error: "This application has already been reviewed.",
      }, 409);
    }

    await prisma.$transaction([
      prisma.sellerProfile.update({
        where: { id: seller.id },
        data: { status: "APPROVED" },
      }),

      prisma.user.updateMany({
        where: {
          id: seller.userId,
          role: "BUYER",
        },
        data: {
          role: "SELLER",
        },
      }),
    ]);

    return jsonResponse(request, {
      message: "Seller application approved successfully.",
      seller: {
        id: seller.id,
        storeName: seller.storeName,
        status: "APPROVED",
        role: "SELLER",
      },
    }, 200);

  } catch (error) {
    console.error("Seller approval error:", error);

    return jsonResponse(request, {
      error: "Unable to approve seller application.",
    }, 500);
  }
}

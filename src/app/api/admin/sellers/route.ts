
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
    // Check whether the requester is authenticated.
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

    // Only administrators can view seller applications.
    if (session.user.role !== "ADMIN") {
      return jsonResponse(
        request,
        { error: "Administrator access required." },
        403
      );
    }

    // Retrieve all pending seller applications.
    const applications = await prisma.sellerProfile.findMany({
      where: {
        status: "PENDING",
      },
      select: {
        id: true,
        storeName: true,
        storeSlug: true,
        description: true,
        phone: true,
        status: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return jsonResponse(
      request,
      {
        count: applications.length,
        applications,
      },
      200
    );
  } catch (error) {
    console.error("Admin seller applications error:", error);

    return jsonResponse(
      request,
      { error: "Unable to retrieve seller applications." },
      500
    );
  }
}

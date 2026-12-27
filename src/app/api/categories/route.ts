import { prisma } from "@/lib/prisma";

const allowedOrigin = "http://localhost:8081";

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Vary", "Origin");

  return headers;
}

function jsonResponse(request: Request, data: object, status = 200) {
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
    const categories = await prisma.category.findMany({
      where: {
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
      },
      orderBy: {
        name: "asc",
      },
    });

    return jsonResponse(request, { categories });
  } catch (error) {
    console.error("Categories retrieval error:", error);

    return jsonResponse(
      request,
      { error: "Unable to retrieve product categories." },
      500
    );
  }
}

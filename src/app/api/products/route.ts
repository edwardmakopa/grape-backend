
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { randomUUID } from "node:crypto";

const allowedOrigin = "http://localhost:8081";

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );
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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    // Search and filtering
    const search = (searchParams.get("search") || "").trim();
    const category = (searchParams.get("category") || "").trim();

    // Pagination
    const page = Math.max(
      1,
      Number.parseInt(searchParams.get("page") || "1", 10) || 1
    );

    const limit = Math.min(
      50,
      Math.max(
        1,
        Number.parseInt(searchParams.get("limit") || "12", 10) || 12
      )
    );

    if (search.length > 100 || category.length > 100) {
      return jsonResponse(request, {
        error: "Search or category value is too long.",
      }, 400);
    }

    const where = {
      status: "ACTIVE" as const,
      category: {
        isActive: true,
        ...(category ? { slug: category } : {}),
      },
      ...(search
        ? {
            OR: [
              {
                name: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                description: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
          seller: {
            select: {
              storeName: true,
              storeSlug: true,
            },
          },
          images: {
            orderBy: {
              sortOrder: "asc",
            },
            select: {
              id: true,
              url: true,
              altText: true,
              sortOrder: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        skip: (page - 1) * limit,
        take: limit,
      }),

      prisma.product.count({ where }),
    ]);

    return jsonResponse(request, {
      products,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }, 200);

  } catch (error) {
    console.error("Product catalogue error:", error);

    return jsonResponse(request, {
      error: "Unable to retrieve products.",
    }, 500);
  }
}

export async function POST(request: Request) {
  try {
    // 1. Authenticate the user.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return jsonResponse(request, {
        error: "You must sign in first.",
      }, 401);
    }

    // 2. Verify the user's current database role and seller approval.
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        role: true,
        sellerProfile: {
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (
      !user ||
      !["SELLER", "ADMIN"].includes(user.role) ||
      !user.sellerProfile ||
      user.sellerProfile.status !== "APPROVED"
    ) {
      return jsonResponse(request, {
        error: "Only approved sellers can create products.",
      }, 403);
    }

    // 3. Read and validate the request body.
    const body = await request.json();

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    const description =
      typeof body.description === "string"
        ? body.description.trim()
        : "";

    const categoryId =
      typeof body.categoryId === "string"
        ? body.categoryId.trim()
        : "";

    const sku =
      typeof body.sku === "string"
        ? body.sku.trim() || null
        : null;

    const price = Number(body.price);
    const stock = Number(body.stock);

    if (name.length < 3 || name.length > 100) {
      return jsonResponse(request, {
        error: "Product name must be between 3 and 100 characters.",
      }, 400);
    }

    if (description.length > 2000) {
      return jsonResponse(request, {
        error: "Description cannot exceed 2000 characters.",
      }, 400);
    }

    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      price > 9999999999.99 ||
      !/^\d+(\.\d{1,2})?$/.test(String(body.price))
    ) {
      return jsonResponse(request, {
        error: "Enter a valid price with up to 2 decimal places.",
      }, 400);
    }

    if (
      !Number.isInteger(stock) ||
      stock < 0 ||
      stock > 2147483647
    ) {
      return jsonResponse(request, {
        error: "Stock must be a valid non-negative whole number.",
      }, 400);
    }

    if (!categoryId) {
      return jsonResponse(request, {
        error: "Please select a product category.",
      }, 400);
    }

    if (sku && sku.length > 100) {
      return jsonResponse(request, {
        error: "SKU cannot exceed 100 characters.",
      }, 400);
    }

    // 4. Confirm that the category exists and is active.
    const category = await prisma.category.findFirst({
      where: {
        id: categoryId,
        isActive: true,
      },
      select: {
        id: true,
      },
    });

    if (!category) {
      return jsonResponse(request, {
        error: "Selected category does not exist or is inactive.",
      }, 400);
    }

    // 5. Generate a unique product slug.
    const baseSlug = name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const slug = `${baseSlug}-${randomUUID().slice(0, 8)}`;

    // 6. Create the product.
    const product = await prisma.product.create({
      data: {
        sellerId: user.sellerProfile.id,
        categoryId,
        name,
        slug,
        description: description || null,
        price,
        currency: "MWK",
        stock,
        sku,
        status: "DRAFT",
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        price: true,
        currency: true,
        stock: true,
        sku: true,
        status: true,
        category: {
          select: {
            id: true,
            name: true,
          },
        },
        createdAt: true,
      },
    });

    return jsonResponse(request, {
      message: "Product created successfully.",
      product,
    }, 201);

  } catch (error) {
    console.error("Product creation error:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return jsonResponse(request, {
        error: "This SKU is already used by one of your products.",
      }, 409);
    }

    return jsonResponse(request, {
      error: "Unable to create product.",
    }, 500);
  }
}

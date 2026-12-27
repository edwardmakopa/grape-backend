
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const allowedOrigin = "http://localhost:8081";

function corsHeaders(origin: string | null) {
  const headers = new Headers();

  if (origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }

  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "PATCH, OPTIONS");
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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    // 2. Verify seller permissions.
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
        error: "Approved seller access required.",
      }, 403);
    }

    // 3. Get the product ID and verify ownership.
    const { id } = await context.params;

    const existingProduct = await prisma.product.findFirst({
      where: {
        id,
        sellerId: user.sellerProfile.id,
      },
    });

    if (!existingProduct) {
      return jsonResponse(request, {
        error: "Product not found in your store.",
      }, 404);
    }

    // 4. Read the update data.
    const body = await request.json();

    const data: {
      name?: string;
      description?: string | null;
      price?: number;
      stock?: number;
      sku?: string | null;
      categoryId?: string;
      status?: "DRAFT" | "ACTIVE" | "ARCHIVED";
    } = {};

    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        body.name.trim().length < 3 ||
        body.name.trim().length > 100
      ) {
        return jsonResponse(request, {
          error: "Product name must be between 3 and 100 characters.",
        }, 400);
      }

      data.name = body.name.trim();
    }

    if (body.description !== undefined) {
      if (
        typeof body.description !== "string" ||
        body.description.trim().length > 2000
      ) {
        return jsonResponse(request, {
          error: "Description cannot exceed 2000 characters.",
        }, 400);
      }

      data.description = body.description.trim() || null;
    }

    if (body.price !== undefined) {
      const price = Number(body.price);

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

      data.price = price;
    }

    if (body.stock !== undefined) {
      const stock = Number(body.stock);

      if (
        !Number.isInteger(stock) ||
        stock < 0 ||
        stock > 2147483647
      ) {
        return jsonResponse(request, {
          error: "Stock must be a valid non-negative whole number.",
        }, 400);
      }

      data.stock = stock;
    }

    if (body.sku !== undefined) {
      if (
        body.sku !== null &&
        (typeof body.sku !== "string" || body.sku.trim().length > 100)
      ) {
        return jsonResponse(request, {
          error: "SKU cannot exceed 100 characters.",
        }, 400);
      }

      data.sku =
        typeof body.sku === "string" ? body.sku.trim() || null : null;
    }

    if (body.categoryId !== undefined) {
      if (typeof body.categoryId !== "string" || !body.categoryId.trim()) {
        return jsonResponse(request, {
          error: "Invalid product category.",
        }, 400);
      }

      const category = await prisma.category.findFirst({
        where: {
          id: body.categoryId.trim(),
          isActive: true,
        },
        select: { id: true },
      });

      if (!category) {
        return jsonResponse(request, {
          error: "Selected category does not exist or is inactive.",
        }, 400);
      }

      data.categoryId = category.id;
    }

    // 5. Validate status changes.
    if (body.status !== undefined) {
      if (!["DRAFT", "ACTIVE", "ARCHIVED"].includes(body.status)) {
        return jsonResponse(request, {
          error: "Invalid product status.",
        }, 400);
      }

      data.status = body.status;
    }

    if (Object.keys(data).length === 0) {
      return jsonResponse(request, {
        error: "No valid changes were provided.",
      }, 400);
    }

    // 6. Update only this seller's product.
    const product = await prisma.product.update({
      where: { id },
      data,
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
    });

    return jsonResponse(request, {
      message: "Product updated successfully.",
      product,
    }, 200);

  } catch (error) {
    console.error("Product update error:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return jsonResponse(request, {
        error: "This SKU is already used by another product in your store.",
      }, 409);
    }

    return jsonResponse(request, {
      error: "Unable to update product.",
    }, 500);
  }
}

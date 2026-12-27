import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "./prisma";

export const auth = betterAuth({
  appName: "GRAPE",

  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,

  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),

  emailAndPassword: {
    enabled: true,
  },

  user: {
    additionalFields: {
      role: {
        type: ["BUYER", "SELLER", "ADMIN"],
        required: false,
        defaultValue: "BUYER",
        input: false,
      },
    },
  },

  trustedOrigins: [
    "http://localhost:8081",
    "http://localhost:3000",
  ],
});
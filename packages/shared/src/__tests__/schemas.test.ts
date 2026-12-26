import { describe, expect, it } from "vitest";
import {
  BallEventSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  LoginRequestSchema,
  PredictionBucketSchema,
  SignupRequestSchema,
  UserRoleSchema,
} from "../index.js";

describe("@krikbuzz/shared schemas", () => {
  it("validates HealthResponseSchema", () => {
    expect(HealthResponseSchema.parse({ status: "ok" })).toEqual({ status: "ok" });
    expect(() => HealthResponseSchema.parse({ status: "fail" })).toThrow();
  });

  it("validates ErrorResponseSchema", () => {
    const err = { error: { code: "VALIDATION_ERROR", message: "Invalid input" } };
    expect(ErrorResponseSchema.parse(err)).toEqual(err);
  });

  it("validates BallEventSchema", () => {
    const event = {
      type: "ball" as const,
      seq: 101,
      matchId: "demo",
      innings: 1,
      over: 10,
      ball: 2,
      runs: 4,
      wicket: false,
    };
    expect(BallEventSchema.parse(event)).toEqual(event);
    expect(() => BallEventSchema.parse({ ...event, ball: 7 })).toThrow();
  });

  it("validates UserRoleSchema and PredictionBucketSchema", () => {
    expect(UserRoleSchema.parse("fan")).toBe("fan");
    expect(UserRoleSchema.parse("admin")).toBe("admin");
    expect(PredictionBucketSchema.parse("0-5")).toBe("0-5");
    expect(PredictionBucketSchema.parse("6-10")).toBe("6-10");
    expect(PredictionBucketSchema.parse("11+")).toBe("11+");
  });

  it("validates SignupRequestSchema and LoginRequestSchema", () => {
    expect(
      SignupRequestSchema.parse({
        email: "fan@example.com",
        password: "Password123!",
        name: "Cricket Fan",
      })
    ).toEqual({
      email: "fan@example.com",
      password: "Password123!",
      name: "Cricket Fan",
    });

    expect(
      LoginRequestSchema.parse({
        email: "fan@example.com",
        password: "Password123!",
      })
    ).toEqual({
      email: "fan@example.com",
      password: "Password123!",
    });
  });
});

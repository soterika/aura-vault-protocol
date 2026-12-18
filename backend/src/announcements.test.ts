import { describe, it, expect } from "vitest";
import type { Request, Response } from "express";
import {
  ANNOUNCEMENT_MESSAGE_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  createAnnouncement,
  getAnnouncements,
} from "./announcements.js";

function createMockResponse() {
  let statusCode = 200;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

function getStoreLength(): number {
  const mock = createMockResponse();
  getAnnouncements({} as Request, mock.res);
  return (mock.getBody() as unknown[]).length;
}

describe("announcements", () => {
  it("rejects null, array, and primitive bodies with 400 and leaves store unchanged", () => {
    const initialCount = getStoreLength();

    for (const invalidBody of [null, undefined, [], "hello", 42]) {
      const mock = createMockResponse();
      createAnnouncement({ body: invalidBody } as Request, mock.res);

      expect(mock.getStatus()).toBe(400);
      expect(mock.getBody()).toEqual({
        error: "Validation failed",
        details: { body: "Request body must be a JSON object" },
      });
    }

    expect(getStoreLength()).toBe(initialCount);
  });

  it("rejects whitespace-only titles and non-string fields with 400 field details", () => {
    const initialCount = getStoreLength();

    const whitespaceMock = createMockResponse();
    createAnnouncement(
      { body: { type: "info", title: "   \t\n  " } } as Request,
      whitespaceMock.res
    );
    expect(whitespaceMock.getStatus()).toBe(400);
    expect(whitespaceMock.getBody()).toEqual({
      error: "Validation failed",
      details: { title: "title must not be blank" },
    });

    const objectTitleMock = createMockResponse();
    createAnnouncement(
      {
        body: { type: "invalid", title: { nested: true }, message: 123 },
      } as Request,
      objectTitleMock.res
    );
    expect(objectTitleMock.getStatus()).toBe(400);
    expect(objectTitleMock.getBody()).toEqual({
      error: "Validation failed",
      details: {
        type: "type must be one of: info, warning, critical",
        title: "title must be a non-empty string",
        message: "message must be a string",
      },
    });

    expect(getStoreLength()).toBe(initialCount);
  });

  it("enforces boundary lengths for title and optional message", () => {
    const initialCount = getStoreLength();

    const tooLongTitleMock = createMockResponse();
    createAnnouncement(
      {
        body: {
          type: "warning",
          title: "a".repeat(ANNOUNCEMENT_TITLE_MAX_LENGTH + 1),
        },
      } as Request,
      tooLongTitleMock.res
    );
    expect(tooLongTitleMock.getStatus()).toBe(400);
    expect(tooLongTitleMock.getBody()).toEqual({
      error: "Validation failed",
      details: {
        title: `title must be at most ${ANNOUNCEMENT_TITLE_MAX_LENGTH} characters`,
      },
    });

    const tooLongMessageMock = createMockResponse();
    createAnnouncement(
      {
        body: {
          type: "critical",
          title: "Valid",
          message: "b".repeat(ANNOUNCEMENT_MESSAGE_MAX_LENGTH + 1),
        },
      } as Request,
      tooLongMessageMock.res
    );
    expect(tooLongMessageMock.getStatus()).toBe(400);
    expect(tooLongMessageMock.getBody()).toEqual({
      error: "Validation failed",
      details: {
        message: `message must be at most ${ANNOUNCEMENT_MESSAGE_MAX_LENGTH} characters`,
      },
    });

    expect(getStoreLength()).toBe(initialCount);

    const maxBoundaryMock = createMockResponse();
    createAnnouncement(
      {
        body: {
          type: "info",
          title: `  ${"x".repeat(ANNOUNCEMENT_TITLE_MAX_LENGTH)}  `,
          message: `  ${"y".repeat(ANNOUNCEMENT_MESSAGE_MAX_LENGTH)}  `,
        },
      } as Request,
      maxBoundaryMock.res
    );
    expect(maxBoundaryMock.getStatus()).toBe(201);
    expect(getStoreLength()).toBe(initialCount + 1);
  });

  it("trims titles and accepts valid Unicode", () => {
    const mock = createMockResponse();
    createAnnouncement(
      {
        body: {
          type: "info",
          title: "  🚀 Maintenance Notice — メンテナンス  ",
          message: "  Scheduled upgrade at 02:00 UTC.  ",
        },
      } as Request,
      mock.res
    );

    expect(mock.getStatus()).toBe(201);
    expect(mock.getBody()).toMatchObject({
      type: "info",
      title: "🚀 Maintenance Notice — メンテナンス",
      message: "Scheduled upgrade at 02:00 UTC.",
    });
  });
});

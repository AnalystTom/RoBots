import { isReferralCode } from "@openbot/contracts/referral";
import { isString } from "@openbot/contracts/runtime-values";
import { createFileRoute } from "@tanstack/solid-router";
import { Effect } from "effect";
import { runApiResponse } from "../../../../server/effect-runtime";
import { readJsonObject } from "../../../../server/json-body";
import { apiError, authErrorResponse, json, requestAuthService } from "../../../../server/request-auth";
import { requestSourceIp } from "../../../../server/source-ip";

export const Route = createFileRoute("/v1/auth/robots/sign-in")({
  server: {
    handlers: {
      POST: ({ request }) =>
        runApiResponse(
          Effect.gen(function* () {
            const body = yield* readJsonObject(request);
            if (!isString(body.email) || !isString(body.password)) {
              return apiError(400, "invalid_robots_account_credentials", "Enter your email and password.");
            }
            return json(
              yield* requestAuthService().signInWithRobotsAccount({
                email: body.email,
                password: body.password,
                sourceIp: requestSourceIp(request),
                surface: "desktop",
                referralCode: isReferralCode(body.referralCode) ? body.referralCode : null,
              }),
            );
          }),
          (error) => {
            if (error instanceof SyntaxError) {
              return apiError(400, "invalid_json", "The request body is invalid.");
            }
            return authErrorResponse(error);
          },
        ),
    },
  },
});

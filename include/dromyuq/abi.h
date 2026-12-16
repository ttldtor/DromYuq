/* Copyright 2026 ttldtor
 * SPDX-License-Identifier: BSL-1.0
 */

/** @file abi.h
 *  @brief Versioned x64 C interface to the native ruleset.
 */

#ifndef DROMYUQ_ABI_H
#define DROMYUQ_ABI_H

#include <stdint.h>

/** @cond INTERNAL_MACROS */
#if defined(_WIN32) && defined(DROMYUQ_BUILD_DLL)
#define DROMYUQ_API __declspec(dllexport)
#elif defined(_WIN32)
#define DROMYUQ_API __declspec(dllimport)
#else
#define DROMYUQ_API __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
#define DROMYUQ_NOEXCEPT noexcept
extern "C" {
#else
#define DROMYUQ_NOEXCEPT
#endif

/** @endcond */

/** Opaque ruleset, allocated and released by the same library. */
typedef struct DromYuqRules DromYuqRules;

/** Values used in int32_t status and decision fields. */
enum DromYuqResult {
  DROMYUQ_OK = 0,        /**< Successful operation. */
  DROMYUQ_NO_MATCH = 0,  /**< No effective rule. */
  DROMYUQ_BLOCK = 1,     /**< Cancel the request. */
  DROMYUQ_EXCEPTION = 2, /**< Allow by exception. */
  DROMYUQ_INVALID = -1,  /**< Invalid argument or size. */
  DROMYUQ_BAD_RULE = -2, /**< Invalid ruleset line. */
  DROMYUQ_INTERNAL = -3  /**< Native exception or allocation failure. */
};

/** Values used in the uint32_t resource field. */
enum DromYuqResource {
  DROMYUQ_SCRIPT = 1, /**< Script subresource. */
  DROMYUQ_IMAGE = 2   /**< Image subresource. */
};

/**
 * Report the layout and semantics of the exported C interface.
 * @return ABI version, currently 1.
 */
DROMYUQ_API uint32_t dromyuqAbiVersion(void) DROMYUQ_NOEXCEPT;

/**
 * Build an immutable ruleset from UTF-8.
 * @param bytes Input buffer borrowed for this call. Null is valid with size 0.
 * @param size Input length in bytes, excluding any terminator, at most 65536.
 * @param rules Required writable output. Receives an owning handle on success,
 *              null on failure. The incoming value is ignored.
 * @param line Required writable output. Receives the one-based bad line, or 0.
 * @return Status from DromYuqResult. Outputs must not alias each other or
 * input.
 */
DROMYUQ_API int32_t dromyuqCreate(const char *bytes, uint32_t size,
                                  DromYuqRules **rules,
                                  uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Evaluate one request without retaining any buffers. Multiple matches may
 * read the same live handle concurrently. Release must not overlap any match.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Canonical lowercase HTTP or HTTPS scheme; borrowed UTF-8.
 * @param schemeSize Scheme length in bytes, 1 to 5.
 * @param host Canonical ASCII host without port; borrowed.
 * @param hostSize Host length in bytes, 1 to 254.
 * @param path UTF-8 path and query, without fragment; borrowed.
 * @param pathSize Path length in bytes, 1 to 16384.
 * @param resource A DromYuqResource value. Other values pass through.
 * @param decision Required writable output. A nonnegative DromYuqResult
 * decision.
 * @param line Required writable output. One-based effective rule line or 0.
 * @return Status from DromYuqResult. Callers must allow on error. Input strings
 *         need no terminators and must be readable for their full declared
 *         lengths. Required buffers must be nonnull and outputs must not alias
 *         input or each other. Unsupported contexts pass through.
 */
DROMYUQ_API int32_t dromyuqMatch(const DromYuqRules *rules, const char *scheme,
                                 uint32_t schemeSize, const char *host,
                                 uint32_t hostSize, const char *path,
                                 uint32_t pathSize, uint32_t resource,
                                 int32_t *decision,
                                 uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Release one owned handle after its final use, before unloading the library.
 * @param rules Handle from dromyuqCreate, or null. A released handle is
 * invalid.
 */
DROMYUQ_API void dromyuqRelease(DromYuqRules *rules) DROMYUQ_NOEXCEPT;

#ifdef __cplusplus
}
#endif

#undef DROMYUQ_NOEXCEPT
#undef DROMYUQ_API

#endif

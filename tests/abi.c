/* Copyright 2026 ttldtor
 * SPDX-License-Identifier: BSL-1.0
 */

#include "dromyuq/abi.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition)                                                       \
  do {                                                                         \
    if (!(condition)) {                                                        \
      fprintf(stderr, "Line %d: %s\n", __LINE__, #condition);                  \
      return EXIT_FAILURE;                                                     \
    }                                                                          \
  } while (0)

static int32_t match(const DromYuqRules *rules, uint32_t type, const char *path,
                     int32_t *decision, uint32_t *line) {
  return dromyuqMatch(rules, "http", 4, "127.0.0.1", 9, path,
                      (uint32_t)strlen(path), type, decision, line);
}

int main(void) {
  DromYuqRules *first = NULL;
  DromYuqRules *second = NULL;
  int32_t decision = -1;
  uint32_t line = 0;
  char source[] = "/promo/$script";
  const char replacement[] = "/promo/$script\n@@/promo/ok.js$script";
  const char bad[] = "/promo/$script\n/bad/$unknown";

  CHECK(dromyuqAbiVersion() == 1);
  CHECK(dromyuqCreate(NULL, 1, &first, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqCreate(NULL, 0, NULL, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqCreate(NULL, 0, &first, NULL) == DROMYUQ_INVALID);
  CHECK(dromyuqCreate(NULL, 0, &first, &line) == DROMYUQ_OK);
  CHECK(first && line == 0);
  dromyuqRelease(first);
  first = NULL;

  CHECK(dromyuqCreate(source, sizeof(source), &first, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!first && line == 1);
  CHECK(dromyuqCreate(source, sizeof(source) - 1, &first, &line) == DROMYUQ_OK);
  CHECK(first && line == 0);
  memset(source, 0, sizeof(source));

  CHECK(match(first, DROMYUQ_SCRIPT, "/promo/ok.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(dromyuqCreate(bad, sizeof(bad) - 1, &second, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!second && line == 2);
  CHECK(match(first, DROMYUQ_SCRIPT, "/promo/ok.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);

  CHECK(dromyuqCreate(replacement, sizeof(replacement) - 1, &second, &line) ==
        DROMYUQ_OK);
  CHECK(second && line == 0);
  dromyuqRelease(first);

  CHECK(match(second, DROMYUQ_SCRIPT, "/promo/ok.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  CHECK(match(second, DROMYUQ_IMAGE, "/promo/ok.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(second, 99, "/promo/ok.js", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(NULL, DROMYUQ_SCRIPT, "/", &decision, &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(second, DROMYUQ_SCRIPT, "/", NULL, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqMatch(second, "http", 4, "site.test", 9, "/", 16385,
                     DROMYUQ_SCRIPT, &decision, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqMatch(second, "http", 4, NULL, 0, "/", 1, DROMYUQ_SCRIPT,
                     &decision, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqCreate("!", 65537, &first, &line) == DROMYUQ_INVALID);
  CHECK(!first && line == 0);
  dromyuqRelease(second);
  dromyuqRelease(NULL);
  return EXIT_SUCCESS;
}

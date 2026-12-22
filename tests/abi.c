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

static int32_t matchContext(const DromYuqRules *rules, uint32_t resource,
                            const char *url, uint32_t party, int32_t *decision,
                            uint32_t *line) {
  return dromyuqMatchWithContext(
    rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, resource, url,
    url ? (uint32_t)strlen(url) : 0, party, decision, line);
}

static int32_t matchSite(const DromYuqRules *rules, uint32_t resource,
                         const char *url, uint32_t party, const char *source,
                         int32_t *decision, uint32_t *line) {
  return dromyuqMatchWithSite(
    rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, resource, url,
    url ? (uint32_t)strlen(url) : 0, party, source,
    source ? (uint32_t)strlen(source) : 0, decision, line);
}

static int sourceEntityContract(void) {
  const char source[] = "||127.0.0.1^$script,domain=shop.*|partner.example\n";
  const char url[] = "http://127.0.0.1/asset.js";
  uint8_t dispositions[1];
  uint32_t lines = 0, line = 0;
  int32_t decision = -1;
  DromYuqRules *rules = NULL;
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 1, &rules, &lines) == DROMYUQ_OK);
  CHECK(dispositions[0] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(dromyuqMatchWithSiteAndMethodAndSourceEntity(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT,
                                                     url, sizeof(url) - 1, DROMYUQ_PARTY_THIRD, "sub.shop.co.uk", 14,
                                                     "sub.shop", 8, NULL, 0, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, "sub.shop.co.uk", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, "partner.example", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK);
  CHECK(dromyuqMatchWithSiteAndMethodAndSourceEntity(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT,
                                                     url, sizeof(url) - 1, DROMYUQ_PARTY_THIRD, "sub.shop.co.uk", 14,
                                                     NULL, 1, NULL, 0, &decision, &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(dromyuqMatchWithSiteAndMethodAndSourceEntity(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT,
                                                     url, sizeof(url) - 1, DROMYUQ_PARTY_THIRD, "sub.shop.co.uk", 14,
                                                     "x", UINT32_MAX, NULL, 0, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int methodContract(void) {
  const char source[] = "/asset.js$script\n@@/asset.js$script,method=post\n";
  const char url[] = "http://127.0.0.1/asset.js";
  const char post[] = {'P', 'O', 'S', 'T'};
  uint8_t dispositions[2];
  uint32_t lines = 0, line = 0;
  int32_t decision = -1;
  DromYuqRules *rules = NULL;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 2, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules != NULL && lines == 2 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(dromyuqMatchWithSiteAndMethod(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT, url,
                                      sizeof(url) - 1, DROMYUQ_PARTY_THIRD, NULL, 0, post, sizeof(post), &decision,
                                      &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  CHECK(dromyuqMatchWithSiteAndMethod(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT, url,
                                      sizeof(url) - 1, DROMYUQ_PARTY_THIRD, NULL, 0, "x", UINT32_MAX, &decision,
                                      &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(dromyuqMatchWithSiteAndMethod(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT, url,
                                      sizeof(url) - 1, DROMYUQ_PARTY_THIRD, NULL, 0, NULL, 1, &decision,
                                      &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int opaquePopupContract(void) {
  const char source[] = "|about:blank$popup,domain=owner.test\n|blob:$popup,domain=owner.test\n";
  uint8_t dispositions[2];
  uint32_t lines = 0, line = 0;
  int32_t decision = -1;
  DromYuqRules *rules = NULL;
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 2, &rules, &lines) == DROMYUQ_OK);
  CHECK(dromyuqMatchPopupURL(rules, "about:blank", 11, "owner.test", 10, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(dromyuqMatchPopupURL(rules, "blob:https://x/id", 17, "owner.test", 10, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(dromyuqMatchPopupURL(rules, "about:blank", 11, NULL, 0, &decision, &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(dromyuqMatchPopupURL(rules, "about:blank", 17001, "owner.test", 10, &decision, &line) == DROMYUQ_INVALID);
  CHECK(dromyuqMatchPopupURL(rules, "about:config", 12, "owner.test", 10, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int preparseContract(void) {
  const uint8_t input[] = "\xEF\xBB\xBF! header\r\n!#if env_legacy\r\n!#include child.txt\r\n"
                          "!#if false\n!#include hidden.txt\n||hidden.test^\n!#endif\n"
                          "||active.test^\n!#endif\n!#include \ninvalid\xFF\n";
  const uint8_t expected[] = {0, 3, 2, 3, 3, 3, 3, 1, 3, 3, 4};
  uint8_t dispositions[11] = {0};
  uint32_t lines = 99;
  CHECK(dromyuqPreparseFilters(input, sizeof(input) - 1, dispositions, 10, &lines) == DROMYUQ_INVALID);
  CHECK(lines == 0);
  CHECK(dromyuqPreparseFilters(input, sizeof(input) - 1, dispositions, 11, &lines) == DROMYUQ_OK);
  CHECK(lines == 11 && memcmp(dispositions, expected, sizeof(expected)) == 0);
  CHECK(dromyuqPreparseFilters(NULL, 0, NULL, 0, &lines) == DROMYUQ_OK && lines == 0);
  CHECK(dromyuqPreparseFilters(NULL, 1, dispositions, 11, &lines) == DROMYUQ_INVALID && lines == 0);
  CHECK(dromyuqPreparseFilters(input, sizeof(input) - 1, dispositions, 11, NULL) == DROMYUQ_INVALID);
  return EXIT_SUCCESS;
}

static int badfilterContract(void) {
  const char source[] = "||127.0.0.1^$script,image\n||127.0.0.1^$script,badfilter\n"
                        "@@/typed-exception$script\n@@/typed-exception$badfilter,script\n"
                        "/typed-exception$script\n@@/cosmetic$ehide\n"
                        "@@/cosmetic$generichide,badfilter\n/typeless\n"
                        "/typeless$script,badfilter\n/unmatched$badfilter\n";
  const uint8_t expected[] = {1, 8, 7, 8, 1, 1, 8, 1, 8, 8};
  DromYuqRules *rules = NULL;
  uint8_t dispositions[10] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_IMPORT_CANCELLED == 7 && DROMYUQ_IMPORT_BADFILTER == 8 &&
        dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 9,
                             &rules, &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0 && dispositions[0] == 99);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 10,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 10 &&
        memcmp(dispositions, expected, sizeof(expected)) == 0 &&
        dromyuqCosmeticExceptions(rules) == 2);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/typed-exception",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/typeless",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 8);
  CHECK(matchContext(rules, DROMYUQ_GENERICHIDE, "http://127.0.0.1/cosmetic",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SPECIFICHIDE, "http://127.0.0.1/cosmetic",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 6);
  CHECK(match(rules, DROMYUQ_IMAGE, "/", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  dromyuqRelease(rules);
  rules = NULL;

  const char allCancelled[] =
    "@@||127.0.0.1^$elemhide\n@@||127.0.0.1^$elemhide,badfilter";
  CHECK(dromyuqImportFilters(allCancelled, sizeof(allCancelled) - 1,
                             dispositions, 2, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 2 && dispositions[0] == DROMYUQ_IMPORT_CANCELLED &&
        dispositions[1] == DROMYUQ_IMPORT_BADFILTER &&
        dromyuqCosmeticExceptions(rules) == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char legacy[] = "||127.0.0.1^$script,badfilter";
  CHECK(dromyuqImportHosts(legacy, sizeof(legacy) - 1, dispositions, 1, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(legacy, sizeof(legacy) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);
  return EXIT_SUCCESS;
}

static int cosmeticContract(void) {
  const char source[] =
    "! synthetic cosmetic contexts\n@@/generic$ghide\n@@/specific$shide\n"
    "@@/both$elemhide\n@@||127.0.0.1:8080/fixed^$generichide\n"
    "@@*/cosmetic-net*|$specifichide\n"
    "@@/scoped$ehide,1p,domain=owner.test|~blocked.owner.test\n"
    "/network-default\n/network-negative$~script\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[9] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_GENERICHIDE == 10 && DROMYUQ_SPECIFICHIDE == 11 &&
        dromyuqAbiVersion() == 1);
  CHECK(dromyuqCosmeticExceptions(NULL) == 0);
  CHECK(dromyuqImportFilters(NULL, 0, NULL, 0, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && dromyuqCosmeticExceptions(rules) == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 9,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 9 && dispositions[0] == DROMYUQ_IMPORT_IGNORED &&
        dromyuqCosmeticExceptions(rules) == 3);
  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_SPECIFICHIDE;
       ++resource) {
    const int generic = resource == DROMYUQ_GENERICHIDE;
    const int specific = resource == DROMYUQ_SPECIFICHIDE;
    const int cosmetic = generic || specific;
    CHECK(matchContext(rules, resource, "http://127.0.0.1/GENERIC",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (generic ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (generic ? 2 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/SPECIFIC",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (specific ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (specific ? 3 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/BOTH",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (cosmetic ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (cosmetic ? 4 : 0));
  }

  CHECK(matchContext(rules, DROMYUQ_GENERICHIDE, "http://127.0.0.1:8080/fixed",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 5);
  CHECK(matchContext(rules, DROMYUQ_SPECIFICHIDE,
                     "http://127.0.0.1/cosmetic-net", DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 6);
  for (uint32_t resource = DROMYUQ_GENERICHIDE;
       resource <= DROMYUQ_SPECIFICHIDE; ++resource) {
    CHECK(matchSite(rules, resource, "http://127.0.0.1/scoped",
                    DROMYUQ_PARTY_FIRST, "sub.owner.test", &decision,
                    &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_EXCEPTION && line == 7);
    CHECK(matchSite(rules, resource, "http://127.0.0.1/scoped",
                    DROMYUQ_PARTY_UNKNOWN, "owner.test", &decision,
                    &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
    CHECK(matchSite(rules, resource, "http://127.0.0.1/scoped",
                    DROMYUQ_PARTY_FIRST, "blocked.owner.test", &decision,
                    &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
    CHECK(matchSite(rules, resource, "http://127.0.0.1/scoped",
                    DROMYUQ_PARTY_FIRST, NULL, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
    CHECK(matchContext(rules, resource, "http://127.0.0.1/network-default",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
    CHECK(matchContext(rules, resource, "http://127.0.0.1/network-negative",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
    CHECK(match(rules, resource, "/both", &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  }
  dromyuqRelease(rules);
  rules = NULL;

  const char genericHost[] = "@@||127.0.0.1^$ghide";
  CHECK(dromyuqImportFilters(genericHost, sizeof(genericHost) - 1, dispositions,
                             1, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && dromyuqCosmeticExceptions(rules) == 1);
  CHECK(matchContext(rules, DROMYUQ_GENERICHIDE, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 1);
  CHECK(matchContext(rules, DROMYUQ_SPECIFICHIDE, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqImportHosts(genericHost, sizeof(genericHost) - 1, dispositions,
                           1, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dromyuqCosmeticExceptions(rules) == 0);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(genericHost, sizeof(genericHost) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  const char manual[] = "||127.0.0.1^";
  CHECK(dromyuqCreate(manual, sizeof(manual) - 1, &rules, &line) == DROMYUQ_OK);
  CHECK(rules && dromyuqCosmeticExceptions(rules) == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int fontContract(void) {
  const char source[] = "! font source\n/typed-font$font\n"
                        "@@/typed-font?allowed$font\n"
                        "||127.0.0.1:8080/font-file^$font\n"
                        "*/font-net*|$font\n"
                        "/scoped$font,3p,domain=origin.test\n"
                        "/negative$~font\n/unqualified\n/mix$font,media\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[9] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_POPUP == 6 && DROMYUQ_MEDIA == 7 && DROMYUQ_DOCUMENT == 8 &&
        DROMYUQ_FONT == 9 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 9,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 9 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);
  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_FONT;
       ++resource) {
    const int font = resource == DROMYUQ_FONT;
    const int mixed = font || resource == DROMYUQ_MEDIA;
    CHECK(matchContext(rules, resource, "http://127.0.0.1/TYPED-FONT",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (font ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (font ? 2 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/typed-font?allowed",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (font ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (font ? 3 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/mix",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (mixed ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (mixed ? 9 : 0));
  }

  CHECK(matchContext(rules, DROMYUQ_FONT, "http://127.0.0.1:8080/font-file",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  CHECK(matchContext(rules, DROMYUQ_FONT, "http://127.0.0.1/font-net",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchSite(rules, DROMYUQ_FONT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_THIRD, "origin.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 6);
  CHECK(matchSite(rules, DROMYUQ_FONT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_UNKNOWN, "origin.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_FONT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_THIRD, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_FONT, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 7);
  CHECK(matchContext(rules, DROMYUQ_FONT, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 8);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(rules, DROMYUQ_FONT, "/unqualified", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char explicitType[] = "||127.0.0.1^$font";
  CHECK(dromyuqImportHosts(explicitType, sizeof(explicitType) - 1, dispositions,
                           1, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(explicitType, sizeof(explicitType) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  const char manual[] = "||127.0.0.1^";
  CHECK(dromyuqCreate(manual, sizeof(manual) - 1, &rules, &line) == DROMYUQ_OK);
  CHECK(rules);
  CHECK(matchContext(rules, DROMYUQ_FONT, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int objectContract(void) {
  const char source[] = "/typed$object\n@@/typed?allowed$object-subrequest\n"
                        "/negative$~object\n/unqualified\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[4] = {0};
  uint32_t lines = 0;
  uint32_t line = 0;
  int32_t decision = -1;

  CHECK(DROMYUQ_OBJECT == 12 && DROMYUQ_SPECIFICHIDE == 11 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 4, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 4 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED && dispositions[2] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(matchContext(rules, DROMYUQ_OBJECT, "http://127.0.0.1/typed", DROMYUQ_PARTY_UNKNOWN, &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchContext(rules, DROMYUQ_OBJECT, "http://127.0.0.1/typed?allowed", DROMYUQ_PARTY_UNKNOWN, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  CHECK(matchContext(rules, DROMYUQ_OBJECT, "http://127.0.0.1/negative", DROMYUQ_PARTY_UNKNOWN, &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_OBJECT, "http://127.0.0.1/unqualified", DROMYUQ_PARTY_UNKNOWN, &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  CHECK(match(rules, DROMYUQ_OBJECT, "/typed", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int documentContract(void) {
  const char source[] = "! document source\n/typed-document$document\n"
                        "@@/typed-document?allowed$doc\n"
                        "||127.0.0.1:8080/page^$document\n"
                        "*/document-net*|$doc\n"
                        "/scoped$document,1p,domain=owner.test\n"
                        "/negative$~script\n/unqualified\n/mix$doc,media\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[9] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_POPUP == 6 && DROMYUQ_MEDIA == 7 && DROMYUQ_DOCUMENT == 8 &&
        dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 9,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 9 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);
  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_DOCUMENT;
       ++resource) {
    const int document = resource == DROMYUQ_DOCUMENT;
    const int mixed = document || resource == DROMYUQ_MEDIA;
    CHECK(matchContext(rules, resource, "http://127.0.0.1/TYPED-DOCUMENT",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (document ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (document ? 2 : 0));
    CHECK(matchContext(rules, resource,
                       "http://127.0.0.1/typed-document?allowed",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (document ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (document ? 3 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/mix",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (mixed ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (mixed ? 9 : 0));
  }

  CHECK(matchContext(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1:8080/page",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  CHECK(matchContext(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/document-net",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchSite(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_FIRST, "owner.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 6);
  CHECK(matchSite(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_UNKNOWN, "owner.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_FIRST, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_MEDIA, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 8);
  CHECK(match(rules, DROMYUQ_DOCUMENT, "/typed-document", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char aliases[] = "||127.0.0.1^$document\n||127.0.0.1^$doc";
  CHECK(dromyuqImportHosts(aliases, sizeof(aliases) - 1, dispositions, 2,
                           &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 2 && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(aliases, sizeof(aliases) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  return EXIT_SUCCESS;
}

static int mediaContract(void) {
  const char source[] = "! media source\n/typed-media$media\n"
                        "@@/typed-media?allowed$media\n"
                        "||127.0.0.1:8080/track^$media\n"
                        "*/media-net*|$media\n"
                        "/scoped$media,3p,domain=origin.test\n"
                        "/negative$~media\n/unqualified\n/mix$media,popup\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[9] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_POPUP == 6 && DROMYUQ_MEDIA == 7 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 9,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 9 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);
  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_MEDIA;
       ++resource) {
    const int media = resource == DROMYUQ_MEDIA;
    const int mixed = media || resource == DROMYUQ_POPUP;
    CHECK(matchContext(rules, resource, "http://127.0.0.1/TYPED-MEDIA",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (media ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (media ? 2 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/typed-media?allowed",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (media ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (media ? 3 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/mix",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (mixed ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (mixed ? 9 : 0));
  }

  CHECK(matchContext(rules, DROMYUQ_MEDIA, "http://127.0.0.1:8080/track",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  CHECK(matchContext(rules, DROMYUQ_MEDIA, "http://127.0.0.1/media-net",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchSite(rules, DROMYUQ_MEDIA, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_THIRD, "origin.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 6);
  CHECK(matchSite(rules, DROMYUQ_MEDIA, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_UNKNOWN, "origin.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_MEDIA, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 7);
  CHECK(matchContext(rules, DROMYUQ_MEDIA, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 8);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/unqualified",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(rules, DROMYUQ_MEDIA, "/unqualified", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char explicitType[] = "||127.0.0.1^$media";
  CHECK(dromyuqImportHosts(explicitType, sizeof(explicitType) - 1, dispositions,
                           1, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(explicitType, sizeof(explicitType) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  const char legacy[] = "||127.0.0.1^";
  CHECK(dromyuqCreate(legacy, sizeof(legacy) - 1, &rules, &line) == DROMYUQ_OK);
  CHECK(matchContext(rules, DROMYUQ_MEDIA, NULL, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int popunderContract(void) {
  const char source[] = "*$popunder,3p,domain=source.test|mirror.test\n"
                        "@@/allowed$popunder,3p,domain=source.test\n"
                        "*$popunder,3p\n"
                        "*$popunder,1p,domain=source.test\n"
                        "*$popunder,3p,domain=source.test,script\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[5] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_POPUNDER == 18 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 5, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 5);
  CHECK(dispositions[0] == DROMYUQ_IMPORT_IMPORTED && dispositions[1] == DROMYUQ_IMPORT_IMPORTED);
  for (uint32_t index = 2; index < 5; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_UNSUPPORTED);
  }

  CHECK(matchSite(rules, DROMYUQ_POPUNDER, "http://127.0.0.1/ad", DROMYUQ_PARTY_THIRD,
                  "sub.source.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchSite(rules, DROMYUQ_POPUNDER, "http://127.0.0.1/allowed", DROMYUQ_PARTY_THIRD,
                  "source.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  CHECK(matchSite(rules, DROMYUQ_POPUNDER, "http://127.0.0.1/ad", DROMYUQ_PARTY_FIRST,
                  "source.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_POPUNDER, "http://127.0.0.1/ad", DROMYUQ_PARTY_THIRD,
                  "unrelated.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_POPUP, "http://127.0.0.1/ad", DROMYUQ_PARTY_THIRD,
                  "source.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_DOCUMENT, "http://127.0.0.1/ad", DROMYUQ_PARTY_THIRD,
                  "source.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int popupContract(void) {
  const char source[] = "! popup source\n"
                        "/popup$popup\n@@/popup?allowed$popup\n"
                        "||127.0.0.1:8080/fixed^$popup\n"
                        "*/network*|$popup\n"
                        "/scoped$popup,1p,domain=opener.test\n"
                        "/union$popup,script\n"
                        "/negative$~script\n/ordinary\n"
                        "/bad$~popup\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[10] = {99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_POPUP == 6 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 10,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 10 && dispositions[0] == DROMYUQ_IMPORT_IGNORED &&
        dispositions[9] == DROMYUQ_IMPORT_UNSUPPORTED);
  for (uint32_t index = 1; index < 9; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/POPUP",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/popup?allowed",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 3);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1:8080/fixed?x",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/network",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchSite(rules, DROMYUQ_POPUP, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_FIRST, "sub.opener.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 6);
  CHECK(matchSite(rules, DROMYUQ_POPUP, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_UNKNOWN, "opener.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_POPUP, "http://127.0.0.1/scoped",
                  DROMYUQ_PARTY_FIRST, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_POPUP;
       ++resource) {
    const int active = resource == DROMYUQ_SCRIPT || resource == DROMYUQ_POPUP;
    CHECK(matchContext(rules, resource, "http://127.0.0.1/UNION",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (active ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (active ? 7 : 0));
  }

  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/negative",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_POPUP, "http://127.0.0.1/ordinary",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/popup",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(rules, DROMYUQ_POPUP, "/popup", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_POPUNDER + 1, "http://127.0.0.1/popup", DROMYUQ_PARTY_UNKNOWN, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char host[] = "||127.0.0.1^$popup";

  CHECK(dromyuqImportHosts(host, sizeof(host) - 1, dispositions, 1, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(host, sizeof(host) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  return EXIT_SUCCESS;
}

static int sourceContract(void) {
  char source[] =
    "! scopes\n/scoped.js$domain=example.test|~blocked.example.test\n"
    "/scoped.js\n@@/scoped.js?allowed$domain=example.test\n"
    "||127.0.0.1^$stylesheet,domain=example.test\n"
    "@@||127.0.0.1^$domain=allowed.example.test,stylesheet\n"
    "*/api/*|$xhr,domain=example.test,third-party\n"
    "/negative.js$domain=~blocked.test\n";
  const char *url = "http://127.0.0.1/scoped.js";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[8] = {99, 99, 99, 99, 99, 99, 99, 99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 8,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 8 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);

  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  memset(source, 0, sizeof(source));
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_UNKNOWN,
                  "SUB.EXAMPLE.TEST.", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD,
                  "blocked.example.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, NULL,
                  &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, "[::1]",
                  &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/scoped.js?allowed",
                  DROMYUQ_PARTY_FIRST, "example.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 4);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/scoped.js?allowed",
                  DROMYUQ_PARTY_FIRST, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchSite(rules, DROMYUQ_STYLESHEET, NULL, DROMYUQ_PARTY_UNKNOWN,
                  "example.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchSite(rules, DROMYUQ_STYLESHEET, NULL, DROMYUQ_PARTY_THIRD,
                  "allowed.example.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 6);
  CHECK(matchSite(rules, DROMYUQ_STYLESHEET, NULL, DROMYUQ_PARTY_THIRD, NULL,
                  &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_XMLHTTPREQUEST, "http://127.0.0.1/api/data",
                  DROMYUQ_PARTY_THIRD, "example.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 7);
  CHECK(matchSite(rules, DROMYUQ_XMLHTTPREQUEST, "http://127.0.0.1/api/data",
                  DROMYUQ_PARTY_UNKNOWN, "example.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_XMLHTTPREQUEST, "http://127.0.0.1/api/data",
                  DROMYUQ_PARTY_THIRD, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/negative.js",
                  DROMYUQ_PARTY_UNKNOWN, "good.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 8);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/negative.js",
                  DROMYUQ_PARTY_THIRD, "sub.blocked.test", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/negative.js",
                  DROMYUQ_PARTY_THIRD, NULL, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);

  CHECK(dromyuqMatchWithSite(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9,
                             DROMYUQ_SCRIPT, url, (uint32_t)strlen(url),
                             DROMYUQ_PARTY_THIRD, "x", UINT32_MAX, &decision,
                             &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);

  const char nulSource[] = "example.test\0invalid";

  CHECK(dromyuqMatchWithSite(
          rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_SCRIPT, url,
          (uint32_t)strlen(url), DROMYUQ_PARTY_THIRD, nulSource,
          sizeof(nulSource) - 1, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  decision = 99;
  line = 99;
  CHECK(dromyuqMatchWithSite(rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9,
                             DROMYUQ_SCRIPT, url, (uint32_t)strlen(url),
                             DROMYUQ_PARTY_THIRD, NULL, 1, &decision,
                             &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  decision = 99;
  line = 99;
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_UNKNOWN,
                  "example.test", NULL, &line) == DROMYUQ_INVALID);
  CHECK(line == 0);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_UNKNOWN,
                  "example.test", &decision, NULL) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH);
  dromyuqRelease(rules);
  rules = NULL;

  const char oldImport[] = "||127.0.0.1^$domain=example.test";

  CHECK(dromyuqImportHosts(oldImport, sizeof(oldImport) - 1, dispositions, 1,
                           &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 1 && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD,
                  "example.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqCreate(oldImport, sizeof(oldImport) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  return EXIT_SUCCESS;
}

static int networkContract(void) {
  const char source[] = "! network source\n"
                        "|http://127.0.0.1/banner.js|$script\n"
                        "||127.0.0.1:8080/frame^$subdocument,third-party\n"
                        "@@*/frame*allowed|$third-party,subdocument\n"
                        "*/promo/*pixel.gif|$image\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[5] = {99, 99, 99, 99, 99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 5,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 5 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);
  CHECK(dispositions[1] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[3] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[4] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/BANNER.JS",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/banner.js?x",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1:8080/frame?x", DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 3);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1:8080/frame?x", DROMYUQ_PARTY_FIRST,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1:8080/frame?x", DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, "http://127.0.0.1:8080/frameX",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1:8080/frame%20", DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1:8080/frame?allowed", DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 4);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, "http://127.0.0.1/promo/pixel.gif",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, "http://127.0.0.1/promo/pixel.gif?x",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, NULL, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(rules, DROMYUQ_SCRIPT, "/banner.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions, 5, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 5 && dispositions[1] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[3] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[4] == DROMYUQ_IMPORT_UNSUPPORTED);
  dromyuqRelease(rules);
  rules = NULL;

  char oversized[258];

  memset(oversized, 'a', sizeof(oversized));
  oversized[0] = '/';
  oversized[sizeof(oversized) - 1] = '^';
  CHECK(dromyuqImportFilters(oversized, sizeof(oversized), dispositions, 1,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 1 && dispositions[0] == DROMYUQ_IMPORT_LIMIT);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int contextualContract(void) {
  char source[] = "&rb=&uuid=$third-party\n"
                  "||127.0.0.1^$image,third-party\n"
                  "@@&rb=&uuid=allowed$third-party,script";
  const char *url = "http://127.0.0.1/asset.js?x&RB=&UUID=";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[4] = {255, 255, 255, 255};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 2,
                             &rules, &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0 && dispositions[0] == 255);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 4,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 3 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_IMPORTED && dispositions[3] == 255);
  memset(source, 0, sizeof(source));

  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_FIRST, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT,
                     "http://127.0.0.1/asset.js?x&rb=&uuid=allowed",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 3);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, NULL, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(dromyuqMatchWithContext(
          rules, "http", 4, "127.0.0.1", 9, "/asset.js", 9, DROMYUQ_IMAGE, "!",
          17001, DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(match(rules, DROMYUQ_IMAGE, "/asset.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, 99, &decision, &line) ==
        DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  line = 99;
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, NULL,
                     &line) == DROMYUQ_INVALID);
  CHECK(line == 0);
  CHECK(dromyuqMatchWithContext(rules, "http", 4, "127.0.0.1", 9, "/asset.js",
                                9, DROMYUQ_SCRIPT, NULL, 1, DROMYUQ_PARTY_THIRD,
                                &decision, &line) == DROMYUQ_INVALID);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportFilters(NULL, 0, NULL, 0, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 0);
  dromyuqRelease(rules);
  rules = (DromYuqRules *)(uintptr_t)1;
  CHECK(dromyuqImportFilters(NULL, 0, NULL, 0, &rules, NULL) ==
        DROMYUQ_INVALID);
  CHECK(!rules);
  lines = 99;
  CHECK(dromyuqImportFilters(NULL, 0, NULL, 0, NULL, &lines) ==
        DROMYUQ_INVALID);
  CHECK(lines == 0);

  return EXIT_SUCCESS;
}

static int subdocumentContract(void) {
  const char source[] = "&subaffid=%$subdocument,third-party\n"
                        "||127.0.0.1^$third-party,subdocument\n"
                        "@@&subaffid=%25allowed$third-party,subdocument\n"
                        "||127.0.0.1^$subdocument,unknown-type";
  const char *url = "http://127.0.0.1/frame?x&subaffid=%25";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[4] = {255, 255, 255, 255};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_SUBDOCUMENT == 3 && dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 4,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 4 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[3] == DROMYUQ_IMPORT_UNSUPPORTED);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_FIRST,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_IMAGE, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT,
                     "http://127.0.0.1/frame?x&SUBAFFID=%25allowed",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 3);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, NULL, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(match(rules, DROMYUQ_SUBDOCUMENT, "/frame", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions, 4, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 4 && dispositions[0] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_UNSUPPORTED);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqCreate("||127.0.0.1^", 12, &rules, &line) == DROMYUQ_OK);
  CHECK(match(rules, DROMYUQ_SUBDOCUMENT, "/frame", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportFilters("||127.0.0.1^", 12, dispositions, 1, &rules,
                             &lines) == DROMYUQ_OK);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, url, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int stylesheetExclusionContract(void) {
  const char source[] = "! source\n-ad-manager/$~stylesheet\n"
                        "@@-ad-manager/allowed$~stylesheet\n";
  const char *url = "http://127.0.0.1/vendor-AD-MANAGER/asset";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[3] = {255, 255, 255};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 3,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 3 && dispositions[0] == DROMYUQ_IMPORT_IGNORED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_IMPORTED);

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_SUBDOCUMENT;
       ++resource) {
    CHECK(matchContext(rules, resource, url, DROMYUQ_PARTY_FIRST, &decision,
                       &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_BLOCK && line == 2);
    CHECK(matchContext(rules, resource,
                       "http://127.0.0.1/vendor-ad-manager/allowed",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_EXCEPTION && line == 3);
  }

  CHECK(matchContext(rules, DROMYUQ_STYLESHEET, url, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_XMLHTTPREQUEST, url, DROMYUQ_PARTY_UNKNOWN,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 2);
  CHECK(matchContext(rules, 99, url, DROMYUQ_PARTY_THIRD, &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT,
                     "http://127.0.0.1/vendor-ad-manager2/asset",
                     DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(match(rules, DROMYUQ_SUBDOCUMENT, "/vendor-ad-manager/frame", &decision,
              &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions, 3, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 3 && dispositions[1] == DROMYUQ_IMPORT_UNSUPPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_UNSUPPORTED);
  CHECK(matchContext(rules, DROMYUQ_SCRIPT, url, DROMYUQ_PARTY_THIRD, &decision,
                     &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  const char host[] = "||127.0.0.1^$third-party,~stylesheet";

  CHECK(dromyuqImportFilters(host, sizeof(host) - 1, dispositions, 1, &rules,
                             &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 1 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, NULL, DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchContext(rules, DROMYUQ_SUBDOCUMENT, NULL, DROMYUQ_PARTY_FIRST,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int stylesheetAndXhrContract(void) {
  const char source[] =
    "! typed resources\n/typed.css$stylesheet\n"
    "@@/allowed/typed.css$stylesheet\n"
    "|http://127.0.0.1/api/*|$third-party,xmlhttprequest\n"
    "@@*/api/*allowed|$xhr,third-party\n"
    "/negative$~stylesheet\n@@/negative-allowed$~stylesheet\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[7] = {99, 99, 99, 99, 99, 99, 99};
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  CHECK(DROMYUQ_STYLESHEET == 4 && DROMYUQ_XMLHTTPREQUEST == 5 &&
        dromyuqAbiVersion() == 1);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 7,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 7 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);

  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_IMPORTED);
  }

  for (uint32_t resource = DROMYUQ_SCRIPT; resource <= DROMYUQ_XMLHTTPREQUEST;
       ++resource) {
    const int css = resource == DROMYUQ_STYLESHEET;
    const int xhr = resource == DROMYUQ_XMLHTTPREQUEST;

    CHECK(matchContext(rules, resource, "http://127.0.0.1/TYPED.CSS",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (css ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (css ? 2 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/allowed/typed.css",
                       DROMYUQ_PARTY_FIRST, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (css ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (css ? 3 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/API/data",
                       DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (xhr ? DROMYUQ_BLOCK : DROMYUQ_NO_MATCH) &&
          line == (xhr ? 4 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/api/allowed",
                       DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (xhr ? DROMYUQ_EXCEPTION : DROMYUQ_NO_MATCH) &&
          line == (xhr ? 5 : 0));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/negative",
                       DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (css ? DROMYUQ_NO_MATCH : DROMYUQ_BLOCK) &&
          line == (css ? 0 : 6));
    CHECK(matchContext(rules, resource, "http://127.0.0.1/negative-allowed",
                       DROMYUQ_PARTY_FIRST, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == (css ? DROMYUQ_NO_MATCH : DROMYUQ_EXCEPTION) &&
          line == (css ? 0 : 7));
  }

  CHECK(matchContext(rules, DROMYUQ_XMLHTTPREQUEST, "http://127.0.0.1/api/data",
                     DROMYUQ_PARTY_FIRST, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchContext(rules, DROMYUQ_XMLHTTPREQUEST, "http://127.0.0.1/api/data",
                     DROMYUQ_PARTY_UNKNOWN, &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);

  for (uint32_t resource = DROMYUQ_STYLESHEET;
       resource <= DROMYUQ_XMLHTTPREQUEST; ++resource) {
    CHECK(match(rules, resource, "/typed.css/api/data/negative", &decision,
                &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  }

  CHECK(matchContext(rules, 6, "http://127.0.0.1/negative", DROMYUQ_PARTY_THIRD,
                     &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions, 7, &rules,
                           &lines) == DROMYUQ_OK);

  for (uint32_t index = 1; index < lines; ++index) {
    CHECK(dispositions[index] == DROMYUQ_IMPORT_UNSUPPORTED);
  }

  dromyuqRelease(rules);
  rules = NULL;

  const char unqualified[] = "||127.0.0.1^\n/api/data\n*/negative*|";

  CHECK(dromyuqImportFilters(unqualified, sizeof(unqualified) - 1, dispositions,
                             3, &rules, &lines) == DROMYUQ_OK);

  for (uint32_t resource = DROMYUQ_STYLESHEET;
       resource <= DROMYUQ_XMLHTTPREQUEST; ++resource) {
    CHECK(matchContext(rules, resource, "http://127.0.0.1/api/data/negative",
                       DROMYUQ_PARTY_THIRD, &decision, &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  }

  dromyuqRelease(rules);
  rules = NULL;

  const char manual[] = "/typed.css$stylesheet";

  CHECK(dromyuqCreate(manual, sizeof(manual) - 1, &rules, &line) ==
        DROMYUQ_BAD_RULE);
  CHECK(!rules && line == 1);

  const char oldManual[] = "||127.0.0.1^";

  CHECK(dromyuqCreate(oldManual, sizeof(oldManual) - 1, &rules, &line) ==
        DROMYUQ_OK);

  for (uint32_t resource = DROMYUQ_STYLESHEET;
       resource <= DROMYUQ_XMLHTTPREQUEST; ++resource) {
    CHECK(matchContext(rules, resource, NULL, DROMYUQ_PARTY_THIRD, &decision,
                       &line) == DROMYUQ_OK);
    CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  }

  CHECK(match(rules, DROMYUQ_SCRIPT, "/asset.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  dromyuqRelease(rules);

  return EXIT_SUCCESS;
}

static int importContract(void) {
  char source[] = "[Adblock Plus 2.0]\n"
                  "||127.0.0.1^$script\n"
                  "/promo/$script\n"
                  "||127.0.0.1^$image\n"
                  "@@||127.0.0.1^$script\n"
                  "!\xFF\n"
                  "||127.0.0.1^$unknown";
  uint8_t dispositions[8];
  const uint8_t expected[] = {
    DROMYUQ_IMPORT_IGNORED,     DROMYUQ_IMPORT_IMPORTED,
    DROMYUQ_IMPORT_UNSUPPORTED, DROMYUQ_IMPORT_IMPORTED,
    DROMYUQ_IMPORT_IMPORTED,    DROMYUQ_IMPORT_INVALID,
    DROMYUQ_IMPORT_UNSUPPORTED};
  DromYuqRules *rules = NULL;
  uint32_t lines = 99;
  uint32_t line = 99;
  int32_t decision = -1;

  memset(dispositions, 255, sizeof(dispositions));
  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions, 6, &rules,
                           &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0 && dispositions[0] == 255);
  CHECK(dromyuqImportHosts(source, sizeof(source) - 1, dispositions,
                           sizeof(dispositions), &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 7);
  CHECK(memcmp(dispositions, expected, sizeof(expected)) == 0);
  CHECK(dispositions[7] == 255);
  memset(source, 0, sizeof(source));

  CHECK(match(rules, DROMYUQ_SCRIPT, "/", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 5);
  CHECK(match(rules, DROMYUQ_IMAGE, "/", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 4);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqImportHosts(NULL, 0, NULL, 0, &rules, &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 0);
  dromyuqRelease(rules);
  rules = NULL;
  CHECK(dromyuqImportHosts("\xEF\xBB\xBF", 3, dispositions, 1, &rules,
                           &lines) == DROMYUQ_OK);
  CHECK(rules && lines == 1 && dispositions[0] == DROMYUQ_IMPORT_IGNORED);
  dromyuqRelease(rules);

  rules = (DromYuqRules *)(uintptr_t)1;
  CHECK(dromyuqImportHosts(NULL, 1, dispositions, sizeof(dispositions), &rules,
                           &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0);
  lines = 99;
  CHECK(dromyuqImportHosts(NULL, 0, NULL, 0, NULL, &lines) == DROMYUQ_INVALID);
  CHECK(lines == 0);
  rules = (DromYuqRules *)(uintptr_t)1;
  CHECK(dromyuqImportHosts(NULL, 0, NULL, 0, &rules, NULL) == DROMYUQ_INVALID);
  CHECK(!rules);
  CHECK(dromyuqImportHosts("!", 1, NULL, 1, &rules, &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0);
  CHECK(dromyuqImportHosts(NULL, 0, NULL, 1, &rules, &lines) ==
        DROMYUQ_INVALID);
  CHECK(!rules && lines == 0);
  CHECK(dromyuqImportHosts("!", 8388609, dispositions, sizeof(dispositions),
                           &rules, &lines) == DROMYUQ_INVALID);
  CHECK(!rules && lines == 0);

  return EXIT_SUCCESS;
}

static int regexUnavailableUrlContract(void) {
  const char source[] =
    "||127.0.0.1^$script\n@@/ad[0-9]+/$script,domain=example.test\n";
  const char allowed[] = "||127.0.0.1^$script\n@@||127.0.0.1^$script\n"
                         "@@/ad[0-9]+/$script,domain=example.test\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[3] = {0};
  uint32_t lines = 0;
  uint32_t line = 99;
  int32_t decision = 99;

  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, 3,
                             &rules, &lines) == DROMYUQ_OK);
  CHECK(lines == 2 && dispositions[0] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[1] == DROMYUQ_IMPORT_IMPORTED);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, NULL, DROMYUQ_PARTY_UNKNOWN,
                  "example.test", &decision, &line) == DROMYUQ_INDETERMINATE);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  dromyuqRelease(rules);

  rules = NULL;
  CHECK(dromyuqImportFilters(allowed, sizeof(allowed) - 1, dispositions, 3,
                             &rules, &lines) == DROMYUQ_OK);
  decision = 99;
  line = 99;
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, NULL, DROMYUQ_PARTY_UNKNOWN,
                  "example.test", &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int textRegexContract(void) {
  DromYuqRules *rules = NULL;
  uint32_t line = 99;
  uint32_t index = 99;
  uint32_t budget = 1000000;
  int32_t matched = 99;
  int32_t decision = -1;
  char pattern[] = "Sponsor(ed)?";
  const char source[] = "||127.0.0.1^$script";
  const char binary[] = {'a', 0, 'b'};

  CHECK(dromyuqAbiVersion() == 1);
  CHECK(dromyuqCreate(source, sizeof(source) - 1, &rules, &line) == DROMYUQ_OK);
  CHECK(dromyuqAddTextRegex(rules, pattern, sizeof(pattern) - 1, 0, &index) ==
        DROMYUQ_OK);
  CHECK(index == 0);
  memset(pattern, 'x', sizeof(pattern));
  CHECK(dromyuqMatchTextRegex(rules, index, "Sponsored item", 14, &budget,
                              &matched) == DROMYUQ_OK);
  CHECK(matched == 1 && budget < 1000000);
  CHECK(dromyuqMatchTextRegex(rules, index, "sponsored item", 14, &budget,
                              &matched) == DROMYUQ_OK);
  CHECK(matched == 0);
  CHECK(dromyuqAddTextRegex(rules, "Sponsor(ed)?", 12,
                            DROMYUQ_TEXT_REGEX_IGNORE_CASE,
                            &index) == DROMYUQ_OK);
  CHECK(index == 1);
  CHECK(dromyuqMatchTextRegex(rules, index, "sponsored item", 14, &budget,
                              &matched) == DROMYUQ_OK);
  CHECK(matched == 1);
  CHECK(dromyuqAddTextRegex(rules, "(?=unsafe)", 10, 0, &index) ==
          DROMYUQ_BAD_RULE &&
        index == 0);
  CHECK(dromyuqAddTextRegex(rules, "(", 1, 0, &index) == DROMYUQ_BAD_RULE &&
        index == 0);
  CHECK(dromyuqAddTextRegex(rules, "", 0, 0, &index) == DROMYUQ_OK &&
        index == 2);
  CHECK(dromyuqMatchTextRegex(rules, index, "", 0, &budget, &matched) ==
          DROMYUQ_OK &&
        matched == 1);
  CHECK(dromyuqAddTextRegex(rules, binary, 3, 0, &index) == DROMYUQ_OK &&
        index == 3);
  CHECK(dromyuqMatchTextRegex(rules, index, binary, 3, &budget, &matched) ==
          DROMYUQ_OK &&
        matched == 1);
  CHECK(dromyuqMatchTextRegex(rules, index, binary, 1, &budget, &matched) ==
          DROMYUQ_OK &&
        matched == 0);
  CHECK(match(rules, DROMYUQ_SCRIPT, "/asset.js", &decision, &line) ==
        DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int textRegexInvalidContract(void) {
  DromYuqRules *rules = NULL;
  uint32_t line = 99;
  uint32_t index = 99;
  uint32_t budget = 456;
  int32_t matched = 99;
  const char nonAscii[] = {(char)0xFF};

  CHECK(dromyuqAddTextRegex(NULL, "a", 1, 0, &index) == DROMYUQ_INVALID &&
        index == 0);
  CHECK(dromyuqCreate(NULL, 0, &rules, &line) == DROMYUQ_OK);
  CHECK(dromyuqAddTextRegex(rules, NULL, 0, 0, &index) == DROMYUQ_INVALID &&
        index == 0);
  CHECK(dromyuqAddTextRegex(rules, "a", 1, 2, &index) == DROMYUQ_INVALID &&
        index == 0);
  CHECK(dromyuqAddTextRegex(rules, "a", 1, 0, NULL) == DROMYUQ_INVALID);
  CHECK(dromyuqAddTextRegex(rules, "a", UINT32_MAX, 0, &index) ==
          DROMYUQ_BAD_RULE &&
        index == 0);
  CHECK(dromyuqAddTextRegex(rules, "a", 1, 0, &index) == DROMYUQ_OK &&
        index == 0);
  CHECK(dromyuqMatchTextRegex(NULL, 0, "a", 1, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(matched == 0 && budget == 456);
  CHECK(dromyuqMatchTextRegex(rules, 1, "a", 1, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(matched == 0 && budget == 456);
  CHECK(dromyuqMatchTextRegex(rules, UINT32_MAX, "a", 1, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(dromyuqMatchTextRegex(rules, 0, NULL, 0, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 17001, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(dromyuqMatchTextRegex(rules, 0, nonAscii, 1, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(matched == 0 && budget == 456);
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 1, NULL, &matched) ==
        DROMYUQ_INVALID);
  CHECK(matched == 0);
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 1, &budget, NULL) ==
          DROMYUQ_INVALID &&
        budget == 456);
  budget = 1000001;
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 1, &budget, &matched) ==
        DROMYUQ_INVALID);
  CHECK(budget == 1000001 && matched == 0);
  budget = 1;
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 1, &budget, &matched) ==
        DROMYUQ_INDETERMINATE);
  CHECK(budget == 0 && matched == 0);
  CHECK(dromyuqMatchTextRegex(rules, 0, "a", 1, &budget, &matched) ==
        DROMYUQ_INDETERMINATE);
  CHECK(budget == 0 && matched == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int textRegexLimitsContract(void) {
  DromYuqRules *rules = NULL;
  uint32_t line = 99;
  uint32_t index = 99;
  uint32_t budget = 1000000;
  int32_t matched = 99;
  char text[17000];
  uint32_t i;

  memset(text, 'a', sizeof(text));
  CHECK(dromyuqCreate(NULL, 0, &rules, &line) == DROMYUQ_OK);
  for (i = 0; i < 64; ++i) {
    CHECK(dromyuqAddTextRegex(rules, "a", 1, 0, &index) == DROMYUQ_OK &&
          index == i);
  }
  CHECK(dromyuqAddTextRegex(rules, "b", 1, 0, &index) == DROMYUQ_BAD_RULE &&
        index == 0);
  CHECK(dromyuqMatchTextRegex(rules, 63, text, sizeof(text), &budget,
                              &matched) == DROMYUQ_OK &&
        matched == 1);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqCreate(NULL, 0, &rules, &line) == DROMYUQ_OK);
  for (i = 0; i < 16; ++i) {
    CHECK(dromyuqAddTextRegex(rules, "a{255}", 6, 0, &index) == DROMYUQ_OK &&
          index == i);
  }
  CHECK(dromyuqAddTextRegex(rules, "b", 1, 0, &index) == DROMYUQ_BAD_RULE &&
        index == 0);
  CHECK(dromyuqMatchTextRegex(rules, 15, text, 255, &budget, &matched) ==
          DROMYUQ_OK &&
        matched == 1);
  dromyuqRelease(rules);
  rules = NULL;

  CHECK(dromyuqCreate(NULL, 0, &rules, &line) == DROMYUQ_OK);
  CHECK(dromyuqAddTextRegex(rules, "(a?){256}b", 10, 0, &index) == DROMYUQ_OK);
  budget = 100;
  CHECK(dromyuqMatchTextRegex(rules, index, text, sizeof(text), &budget,
                              &matched) == DROMYUQ_INDETERMINATE);
  CHECK(budget == 0 && matched == 0);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
}

static int inlineScriptContract(void) {
  const char source[] = "$inline-script,domain=127.0.0.1\n"
                        "@@|http://127.0.0.1/allowed?$inline-script\n"
                        "|http://127.0.0.1/cancel?$inline-script\n"
                        "|http://127.0.0.1/cancel?$inline-script,badfilter\n"
                        "|http://127.0.0.1/font?$inline-font\n";
  DromYuqRules *rules = NULL;
  uint8_t dispositions[5];
  int32_t decision = -1;
  uint32_t lines = 0, line = 0;
  CHECK(dromyuqInlinePolicyTypes(NULL) == 0);
  CHECK(dromyuqImportFilters(source, sizeof(source) - 1, dispositions, sizeof(dispositions), &rules, &lines) ==
        DROMYUQ_OK);
  CHECK(lines == 5 && rules && dromyuqInlinePolicyTypes(rules) == 3);
  CHECK(dispositions[0] == DROMYUQ_IMPORT_IMPORTED && dispositions[1] == DROMYUQ_IMPORT_IMPORTED &&
        dispositions[2] == DROMYUQ_IMPORT_CANCELLED && dispositions[3] == DROMYUQ_IMPORT_BADFILTER);
  CHECK(matchSite(rules, DROMYUQ_INLINE_SCRIPT, "http://127.0.0.1/denied?x", DROMYUQ_PARTY_FIRST, "127.0.0.1",
                  &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 1);
  CHECK(matchSite(rules, DROMYUQ_INLINE_SCRIPT, "http://127.0.0.1/allowed?x", DROMYUQ_PARTY_FIRST, "127.0.0.1",
                  &decision, &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_EXCEPTION && line == 2);
  CHECK(matchSite(rules, DROMYUQ_SCRIPT, "http://127.0.0.1/denied?x", DROMYUQ_PARTY_FIRST, "127.0.0.1", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_NO_MATCH && line == 0);
  CHECK(matchSite(rules, DROMYUQ_INLINE_FONT, "http://127.0.0.1/font?x", DROMYUQ_PARTY_FIRST, "127.0.0.1", &decision,
                  &line) == DROMYUQ_OK);
  CHECK(decision == DROMYUQ_BLOCK && line == 5);
  dromyuqRelease(rules);
  return EXIT_SUCCESS;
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
  CHECK(textRegexContract() == EXIT_SUCCESS);
  CHECK(textRegexInvalidContract() == EXIT_SUCCESS);
  CHECK(textRegexLimitsContract() == EXIT_SUCCESS);
  CHECK(popupContract() == EXIT_SUCCESS);
  CHECK(popunderContract() == EXIT_SUCCESS);
  CHECK(mediaContract() == EXIT_SUCCESS);
  CHECK(documentContract() == EXIT_SUCCESS);
  CHECK(fontContract() == EXIT_SUCCESS);
  CHECK(objectContract() == EXIT_SUCCESS);
  CHECK(cosmeticContract() == EXIT_SUCCESS);
  CHECK(opaquePopupContract() == EXIT_SUCCESS);
  CHECK(inlineScriptContract() == EXIT_SUCCESS);
  CHECK(preparseContract() == EXIT_SUCCESS);
  CHECK(badfilterContract() == EXIT_SUCCESS);
  CHECK(regexUnavailableUrlContract() == EXIT_SUCCESS);
  CHECK(sourceContract() == EXIT_SUCCESS);
  CHECK(sourceEntityContract() == EXIT_SUCCESS);
  CHECK(methodContract() == EXIT_SUCCESS);
  CHECK(networkContract() == EXIT_SUCCESS);
  CHECK(contextualContract() == EXIT_SUCCESS);
  CHECK(subdocumentContract() == EXIT_SUCCESS);
  CHECK(stylesheetExclusionContract() == EXIT_SUCCESS);
  CHECK(stylesheetAndXhrContract() == EXIT_SUCCESS);
  CHECK(importContract() == EXIT_SUCCESS);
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

void compareDirectWildcardCosts() {
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/ord-" + std::to_string(index) + "*tail$script\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/" + std::to_string(100000 + 10 * index) + "-extra*tail$script\n";
  }
  constexpr auto HALF_KEYS = 64;
  std::string matchingTail;
  for (std::size_t index = 0; index < HALF_KEYS; ++index) {
    source += "/same-direct-" + std::to_string(index) + "/*\n";
    const auto unique = "/" + std::to_string(200000 + 10 * index) + "-match/";
    source += unique + "*\n";
    matchingTail += unique;
  }
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto imported = std::ranges::count(dispositions, 1);
  constexpr std::string_view HOST = "site.test";
  constexpr auto CALLS = 50;
  for (const auto &[shape, tail] : std::array<std::pair<std::string_view, std::string_view>, 3>{{
         {"miss", "/plain"}, {"common-key", "/same-no-match"}, {"many-keys", matchingTail},
       }}) {
    const auto path = "/" + std::string(dromyuq::MAX_PATH_BYTES - tail.size() - 1, 'x') + std::string(tail);
    const auto url = "https://" + std::string(HOST) + path;
    std::uint32_t winner = 0;
    const auto start = std::chrono::steady_clock::now();
    for (int index = 0; index < CALLS; ++index) {
      winner += rules.matchRequestWithContext({"https", HOST, path, Resource::SCRIPT},
                                              url, dromyuq::Party::THIRD).line;
    }
    const auto elapsed = std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - start);
    std::cout << "direct_wildcard_shape=" << shape << " patterns=" << imported << " url_bytes=" << url.size()
              << " winner=" << winner << " match_ns=" << elapsed.count() / CALLS << '\n';
  }
}

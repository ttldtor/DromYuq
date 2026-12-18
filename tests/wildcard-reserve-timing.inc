void compareWildcardReserveCosts() {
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
  constexpr std::size_t PATTERNS = 8;
  std::string matchingKeys;
  for (std::size_t index = 0; index < PATTERNS; ++index) {
    const auto left = "/" + std::to_string(270000 + index) + "-key/";
    source += left + "*go*tail\n";
    matchingKeys += left;
  }
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto imported = std::ranges::count(dispositions, 1);
  constexpr std::string_view HOST = "site.test";
  constexpr auto CALLS = 50;
  const auto allPatterns = matchingKeys + "gotail";
  for (const auto &[shape, tail] : std::array<std::pair<std::string_view, std::string_view>, 3>{{
         {"miss", "/plain"}, {"all-keys", matchingKeys}, {"all-matches", allPatterns},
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
    std::cout << "wildcard_reserve_shape=" << shape << " patterns=" << imported << " url_bytes=" << url.size()
              << " winner=" << winner << " match_ns=" << elapsed.count() / CALLS << '\n';
  }
}

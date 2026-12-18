void compareFirstHostLabelCosts() {
  std::string source;
  constexpr std::size_t extra = 32;
  for (std::size_t index = 0; index < dromyuq::MAX_LABEL_NETWORK_PATTERNS; ++index) {
    source += "||fill.*/p" + std::to_string(index) + "^\n";
  }
  std::string matchingHost;
  for (std::size_t index = 0; index < extra; ++index) {
    const auto label = "label" + std::to_string(index);
    source += "||" + label + ".*/probe^\n";
    matchingHost += label + '.';
  }
  matchingHost += "test";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto imported = std::ranges::count(dispositions, 1);
  const auto path = "/" + std::string(dromyuq::MAX_PATH_BYTES - 7, 'x') + "/probe";
  std::uint32_t winner = 0;
  constexpr auto calls = 25;
  for (const auto host : std::array<std::string_view, 2>{"ordinary.test", matchingHost}) {
    const auto url = "https://" + std::string(host) + path;
    const auto start = std::chrono::steady_clock::now();
    for (int index = 0; index < calls; ++index) {
      winner += rules.matchRequestWithContext({"https", host, path, Resource::SCRIPT},
                                              url, dromyuq::Party::THIRD).line;
    }
    const auto elapsed = std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - start);
    std::cout << "first_label_shape=" << (host == matchingHost ? "all-labels" : "no-labels")
              << " patterns=" << imported << " url_bytes=" << url.size()
              << " winner=" << winner << " match_ns=" << elapsed.count() / calls << '\n';
  }
}

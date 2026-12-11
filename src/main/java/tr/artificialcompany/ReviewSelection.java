package tr.artificialcompany;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

record ReviewSelection(String path, int first, int last) {
    private static final Pattern RANGE = Pattern.compile("([^:]+):([1-9][0-9]{0,7})-([1-9][0-9]{0,7})");

    static ReviewSelection parse(String spec) {
        if (spec == null) throw invalid();
        var match = RANGE.matcher(spec);
        boolean range = match.matches();
        String path = range ? match.group(1) : spec;
        int first = range ? Integer.parseInt(match.group(2)) : 0;
        int last = range ? Integer.parseInt(match.group(3)) : 0;
        if (last < first || !GitHubReviewSource.reviewable(path)) throw invalid();
        return new ReviewSelection(path, first, last);
    }

    static Map<String, ReviewSelection> validate(List<String> paths) {
        var selected = new LinkedHashMap<String, ReviewSelection>();
        if (paths == null) return selected;
        if (paths.size() > GitHubReviewSource.MAX_FILES) throw invalid();
        for (String spec : paths) {
            var item = parse(spec);
            if (selected.put(item.path(), item) != null) throw invalid();
        }
        return selected;
    }

    String excerpt(String text) {
        if (first == 0) return text;
        var lines = text.lines().toList();
        if (last > lines.size()) throw invalid();
        return String.join("\n", lines.subList(first - 1, last));
    }

    private static ApiFailure invalid() {
        return ApiFailure.invalid("repositoryReview.selection");
    }
}

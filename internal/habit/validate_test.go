package habit

import "testing"

// 1.4: a yes/no goal must be reachable, and a daily one is fixed (1, or 0 if negative).
func TestValidateBooleanGoal(t *testing.T) {
	cases := []struct {
		period string
		neg    bool
		goal   float64
		ok     bool
	}{
		{"daily", false, 1, true},
		{"daily", false, 3, false},
		{"daily", true, 0, true},
		{"daily", true, 1, false},
		{"weekly", false, 7, true},
		{"weekly", false, 10, false},
		{"weekly", true, 2, true},
		{"monthly", false, 30, true},
		{"monthly", false, 40, false},
	}
	for _, c := range cases {
		f := Fields{Name: "h", Type: "boolean", GoalValue: c.goal, GoalPeriod: c.period, IsNegative: c.neg}
		if err := f.Validate(); (err == nil) != c.ok {
			t.Errorf("%s neg=%v goal=%v: err=%v, want ok=%v", c.period, c.neg, c.goal, err, c.ok)
		}
	}
	num := Fields{Name: "h", Type: "numerical", GoalValue: 50, GoalPeriod: "daily"}
	if err := num.Validate(); err != nil {
		t.Errorf("numerical goal 50: %v", err)
	}
}

// 1.8: lengths are counted in characters, not bytes.
func TestValidateCountsRunes(t *testing.T) {
	name := ""
	for i := 0; i < 60; i++ {
		name += "é"
	}
	f := Fields{Name: name, Type: "numerical", GoalValue: 1, GoalPeriod: "daily"}
	if err := f.Validate(); err != nil {
		t.Errorf("60 accented characters refused: %v", err)
	}
}

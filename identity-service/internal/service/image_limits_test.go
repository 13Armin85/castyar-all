package service

import (
	"image"
	"image/color"
	"testing"
)

func TestImageDecodeMemoryBudget(t *testing.T) {
	for _, tt := range []struct {
		name string
		c    image.Config
		want bool
	}{
		{"ordinary photo", image.Config{Width: 4000, Height: 3000, ColorModel: color.NRGBAModel}, true},
		{"16bit compressed bomb", image.Config{Width: 4000, Height: 3000, ColorModel: color.NRGBA64Model}, false},
		{"bounded 16bit photo", image.Config{Width: 3000, Height: 2000, ColorModel: color.NRGBA64Model}, true},
		{"large 8bit allocation", image.Config{Width: 5000, Height: 4000, ColorModel: color.NRGBAModel}, false},
		{"zero size", image.Config{Width: 0, Height: 1, ColorModel: color.GrayModel}, false},
		{"overflow dimensions", image.Config{Width: int(^uint(0) >> 1), Height: 2, ColorModel: color.NRGBAModel}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if safeImageDimensions(tt.c) != tt.want {
				t.Fatalf("unexpected image allocation acceptance: %+v", tt.c)
			}
		})
	}
}

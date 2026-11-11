package service

import (
	"image"
	"image/color"
)

// A compressed image can expand to eight bytes per pixel. Bound decoded
// allocations as well as dimensions before handing untrusted bytes to Decode.
func safeImageDimensions(c image.Config) bool {
	if c.Width <= 0 || c.Height <= 0 || c.Width > 25000000 || c.Height > 25000000 || c.ColorModel == nil {
		return false
	}
	pixels := int64(c.Width) * int64(c.Height)
	bytesPerPixel := int64(4)
	switch c.ColorModel.Convert(color.NRGBA64{}).(type) {
	case color.RGBA64, color.NRGBA64:
		bytesPerPixel = 8
	case color.Gray16:
		bytesPerPixel = 2
	case color.Gray, color.Alpha:
		bytesPerPixel = 1
	}
	return pixels <= 25000000 && pixels <= (64*1024*1024)/bytesPerPixel
}

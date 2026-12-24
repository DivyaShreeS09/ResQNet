# Sensor design

**No device exists or is connected.** This is the hardware design of the original project, kept so it can be built and tested later. The readings under *Sensors and analytics* in the app come from the water model and are marked as an exercise.

## Parts for one node

| Part | Purpose |
|---|---|
| ESP32-WROOM-32 with a LoRaWAN radio | Reads the sensors and sends the message |
| JSN-SR04T ultrasonic sensor | Distance down to the water, about 25 to 450 cm |
| Tipping-bucket rain gauge | One pulse for each tip |
| YF-S201 flow sensor | Flow at a pump outlet. Not suitable for a river or canal |
| 5 V, 2 W solar panel and 18650 lithium battery | Power. Must be sized and tested for several days without sun |

| ESP32 pin | Connected to |
|---|---|
| 5 | JSN-SR04T trigger |
| 18 | JSN-SR04T echo, **through a voltage divider**: the sensor may return 5 V and the ESP32 accepts 3.3 V |
| 19 | Rain gauge pulse |
| 21, 22 | I²C data and clock for the small display |

The original design does not give a pin for the flow sensor.

## From sensor to screen

1. The node reads every 30 seconds. LoRaWAN airtime limits will not normally allow a message that often, so it should send a summary every 5 to 15 minutes, and sooner when the water rises quickly.
2. Water depth = height of the sensor above the bed − measured distance. That height must be measured at each site.
3. The gateway passes the message to ResQNet over HTTPS. It carries the device number, time, readings, battery level and a signature.
4. The server checks the signature, time and device number, then the quality: range, sudden jumps, stuck values and missing messages. A doubtful reading is marked, never deleted.
5. A named person approves the device before its readings appear on the operational map.

## Not built yet

- The address on the server that receives device messages. It should be built with the first real device, so that it can be tested.
- Device firmware.
- Automatic pump starts. The original planned to start pumps 30 minutes before a flood peak. ResQNet has no flood forecast and must not switch equipment. That needs a proven forecast, a safety review and the pump owner's approval.

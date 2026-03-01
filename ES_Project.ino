// Install MPU6050.h (by Electronic Cats) from Tools -> Manage Libraries
// Select board ---> Tools -> Board -> Arduino AVR Boards -> Arduino Nano
// Select Port ----> Tools -> Port -> COMx
// Then upload

#include <Wire.h>
#include <MPU6050.h>

MPU6050 mpu;
int16_t ax, ay, az;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  mpu.initialize();
}

void loop() {
  mpu.getAcceleration(&ax, &ay, &az);

  if (ax > 6000) Serial.print("RIGHT,");
  else if (ax < -6000) Serial.print("LEFT,");
  else Serial.print("CENTER,");

  if (ay < -7000) Serial.println("FORWARD");
  else Serial.println("STOP");

  delay(120);
}